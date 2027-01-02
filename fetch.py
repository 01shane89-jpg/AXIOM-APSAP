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
                    D.append((head[:4].hex(),d,zi.file_size-i,head[8:400].count(0))); A,B=8+l0*W*4,8+l1*W*4
                q0,q1=max(A-pos,0),min(B-pos,len(c))
                if q1>q0: out.append(c[q0:q1])
                pos+=len(c)
                if pos>=B: break
            r.close(); return np.frombuffer(b''.join(out),e+'i2').reshape(l1-l0,W,2)
        except (requests.RequestException,zlib.error,ValueError) as x: err=x; time.sleep(5)
    raise err
T=lambda x:dt.datetime.fromisoformat(x).timestamp()

def look(k):
    b,t,url=J['l'][k]; p=url.split('/'); g=p[3]; sw=b.split('_')[1]; u=f'https://sentinel1.asf.alaska.edu/SLC/S{g[2]}/{g}.zip'
    ti=[i for i in zipfile.ZipFile(Tail(u)).infolist() if i.filename.endswith('.tiff') and f'-{sw.lower()}-slc-vv-' in i.filename][0]
    h=rng(u,ti.header_offset,ti.header_offset+29).content; off=ti.header_offset+30+sum(struct.unpack('<HH',h[26:30]))
    r=rng(u,off,off+ti.compress_size-1,True); z=zlib.decompressobj(-15); head=b''; tail=b''; n_=0
    for c in r.iter_content(1<<20):
        c=z.decompress(c); n_+=len(c); tail=(tail+c)[-400000:]
        if len(head)<4096: head+=c
    i=struct.unpack('<I',head[4:8])[0]; base=n_-len(tail); G=lambda o,l:(tail[o-base:o-base+l] if o>=base else head[o:o+l])
    m=struct.unpack('<H',G(i,2))[0]
    print(n,n_,i,head[8:80].hex())
    for q in range(m):
        x=struct.unpack('<HHII',G(i+2+12*q,12)); print('  ',x, struct.unpack('<4I',G(x[3],16)) if x[0] in(273,279) else '')
for k in (0,-1): look(k)
