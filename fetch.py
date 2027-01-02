import json,os,sys,time,re,io,struct,zipfile,zlib,numpy as np,requests,concurrent.futures as cf,gzip,xml.etree.ElementTree as ET,datetime as dt
n=sys.argv[1]; J=json.load(open('list.json'))[n]; os.makedirs('out',exist_ok=True); 
OK=('earthdata.nasa.gov','asf.alaska.edu')
host=lambda u:(requests.utils.urlparse(u).hostname or '')
trust=lambda u:u.startswith('https://') and any(host(u)==d or host(u).endswith('.'+d) for d in OK)
class S(requests.Session):
    # the token stays on the login redirects between NASA and ASF, and goes nowhere else
    def rebuild_auth(self,p,r):
        if 'Authorization' in p.headers and not trust(p.url): del p.headers['Authorization']
s=S(); H={'Authorization':'Bearer '+os.environ['EARTHDATA_TOKEN'].strip()}
def rng(url,a,b=None,stream=False):
    for k in range(6):
        try:
            r=s.get(url,headers={**H,'Range':f'bytes={a}-{"" if b is None else b}'},stream=stream,timeout=120)
            if r.status_code==206: return r
            st=r.status_code
            if st in(401,403): print([(host(h.url),h.status_code) for h in r.history+[r]])
        except requests.RequestException as e: st=type(e).__name__
        time.sleep(5)
    raise RuntimeError(f'gave up, last {st}')
class Tail(io.RawIOBase):
    # seekable view of a remote zip, enough for zipfile to read its directory and small members
    def __init__(q,url): q.u=url; q.p=0; q.n=int(rng(url,0,9).headers['content-range'].split('/')[1]); q.a=max(0,q.n-400000); q.t=rng(url,q.a).content
    def seekable(q): return True
    def readable(q): return True
    def tell(q): return q.p
    def seek(q,o,w=0): q.p=o if w==0 else q.p+o if w==1 else q.n+o; return q.p
    def read(q,n=-1):
        e=q.n if n<0 else min(q.n,q.p+n)
        if e<=q.p: return b''
        o=q.t[q.p-q.a:e-q.a] if q.p>=q.a else rng(q.u,q.p,e-1).content
        q.p=e; return o
D=[]
def lines(url,zi,l0,l1,wh):
    # inflate the picture only as far as line l1 and keep lines l0..l1
    h=rng(url,zi.header_offset,zi.header_offset+29).content; off=zi.header_offset+30+sum(struct.unpack('<HH',h[26:30]))
    for k in range(4):
        try:
            r=rng(url,off,off+zi.compress_size-1,True); z=zlib.decompressobj(-15) if zi.compress_type==8 else None; head=b''; out=[]; pos=0; W=None
            for c in r.iter_content(1<<20):
                if z: c=z.decompress(c)
                if W is None:
                    head+=c
                    if len(head)<65536: continue
                    c=head; e='<' if head[:2]==b'II' else '>'; i=struct.unpack(e+'I',head[4:8])[0]; W,Hh=wh
                    d=i-W*Hh*4
                    if not 8<=d<4000000: raise RuntimeError(f'layout {head[:16].hex()} {d} {zi.file_size-W*Hh*4}')
                    D.append((head[:4].hex(),d,zi.file_size-i,head[8:400].count(0))); S0=8*Hh+315; assert d-S0 in(0,1),(d,Hh); A,B=S0+l0*W*4,S0+l1*W*4
                q0,q1=max(A-pos,0),min(B-pos,len(c))
                if q1>q0: out.append(c[q0:q1])
                pos+=len(c)
                if pos>=B: break
            r.close(); return np.frombuffer(b''.join(out),e+'i2').reshape(l1-l0,W,2)
        except (requests.RequestException,zlib.error,ValueError) as x: err=x; time.sleep(5)
    raise err
T=lambda x:dt.datetime.fromisoformat(x).timestamp()
def one(a):
    k,(b,t,url)=a
    try:
        p=url.split('/'); g=p[3]; ix=int(p[-1].split('.')[0]); sw=b.split('_')[1]; u=f'https://sentinel1.asf.alaska.edu/SLC/S{g[2]}/{g}.zip'
        zf=zipfile.ZipFile(Tail(u)); nm=zf.infolist(); pat=f'-{sw.lower()}-slc-vv-'
        xm=[i for i in nm if re.search(r'/annotation/[^/]+\.xml$',i.filename) and pat in i.filename][0]; ti=[i for i in nm if i.filename.endswith('.tiff') and pat in i.filename][0]
        raw=zf.read(xm); pr=ET.fromstring(raw); L=int(pr.findtext('.//linesPerBurst'))
        bu=pr.findall('.//swathTiming/burstList/burst')[ix]; dta=float(pr.findtext('.//azimuthTimeInterval')); t0=T(bu.findtext('azimuthTime'))
        gt=dt.datetime.strptime(t,'%Y%m%dT%H%M%S').timestamp()
        if abs(t0-gt)>2.9: return f'time off {t0-gt:.1f}'
        G=np.array([[float(q.findtext('longitude')),float(q.findtext('latitude')),T(q.findtext('azimuthTime')),float(q.findtext('pixel'))] for q in pr.findall('.//geolocationGridPoint')])
        mx,my=G[:,0].mean(),G[:,1].mean(); F=lambda X,Y:np.stack([(X-mx)**i*(Y-my)**j for i in range(4) for j in range(4-i)],-1)
        C=np.linalg.lstsq(F(G[:,0],G[:,1]),np.c_[(G[:,2]-t0)/dta,G[:,3]],rcond=None)[0]
        lo,la=J['c']; ex,ey=J['e']; dx,dy=ex/111.32/np.cos(np.radians(la)),ey/111.0
        Q=F(np.array([lo-dx,lo+dx,lo-dx,lo+dx]),np.array([la-dy,la-dy,la+dy,la+dy]))@C
        W=int(pr.findtext('.//samplesPerBurst')); r0,r1=max(0,int(Q[:,0].min())-30),min(L,int(Q[:,0].max())+30); c0,c1=max(0,int(Q[:,1].min())-150),min(W,int(Q[:,1].max())+150)
        if r1-r0<60 or c1-c0<300: return 'skip'
        z=lines(u,ti,ix*L+r0,ix*L+r1,(W,int(pr.findtext('.//numberOfLines'))))[:,c0:c1]
        rm=float(np.sqrt((z.astype('f4')**2).mean())); assert 2<rm<3000,f'brightness {rm:.0f}'
        np.savez_compressed(f'out/{b}_{t}.npz',re=z[...,0].astype('i2'),im=z[...,1].astype('i2'),w=np.array([r0,c0,L,W,ix]))
        with gzip.open(f'out/{b}_{t}.xml.gz','wb') as o: o.write(raw)
        return 'ok'
    except Exception as e: return f'{type(e).__name__} {str(e)[:120]}'
with cf.ThreadPoolExecutor(4) as ex: R=list(ex.map(one,enumerate(J['l'])))
import collections; print(collections.Counter(R),set(D))
if R.count('ok')==0: sys.exit(1)
