import json,os,sys,time,re,numpy as np,requests,rasterio,concurrent.futures as cf,gzip,xml.etree.ElementTree as ET,datetime as dt
from rasterio.windows import Window
n=sys.argv[1]; J=json.load(open('list.json'))[n]; os.makedirs('out',exist_ok=True); 
OK=('earthdata.nasa.gov','asf.alaska.edu')
host=lambda u:(requests.utils.urlparse(u).hostname or '')
trust=lambda u:u.startswith('https://') and any(host(u)==d or host(u).endswith('.'+d) for d in OK)
class S(requests.Session):
    # the token stays on the login redirects between NASA and ASF, and goes nowhere else
    def rebuild_auth(self,p,r):
        if 'Authorization' in p.headers and not trust(p.url): del p.headers['Authorization']
s=S(); H={'Authorization':'Bearer '+os.environ['EARTHDATA_TOKEN'].strip()}
def get(url,f):
    for k in range(40):
        try:
            r=s.get(url,headers=H,stream=True,timeout=120)
            if r.status_code==200:
                with open(f,'wb') as o:
                    for c in r.iter_content(1<<20): o.write(c)
                return
            st=r.status_code
            if st in(401,403): print([(host(h.url),h.status_code) for h in r.history+[r]]); raise SystemExit(f'status {st}')
        except requests.RequestException as e: st=type(e).__name__
        time.sleep(6)
    raise RuntimeError(f'gave up, last {st}')
T=lambda x:dt.datetime.fromisoformat(x).timestamp()
def one(a):
    k,(b,t,url)=a; f=f'/tmp/{n}_{k}'
    try:
        get(url.replace('.tiff','.xml'),f+'.xml'); get(url,f+'.tiff')
        x=ET.parse(f+'.xml'); root=x.getroot(); sw=b.split('_')[1]; ix=int(re.search(r'/(\d+)\.tiff',url).group(1))
        pr=[q for q in root.iter('product') if (q.findtext('.//adsHeader/swath')or q.findtext('swath'))==sw and (q.findtext('.//adsHeader/polarisation')or q.findtext('polarisation'))=='VV'][0]
        bu=pr.findall('.//swathTiming/burstList/burst')[ix]; dta=float(pr.findtext('.//azimuthTimeInterval')); t0=T(bu.findtext('azimuthTime'))
        G=np.array([[float(q.findtext('longitude')),float(q.findtext('latitude')),T(q.findtext('azimuthTime')),float(q.findtext('pixel'))] for q in pr.findall('.//geolocationGridPoint')])
        mx,my=G[:,0].mean(),G[:,1].mean(); F=lambda X,Y:np.stack([(X-mx)**i*(Y-my)**j for i in range(4) for j in range(4-i)],-1)
        C=np.linalg.lstsq(F(G[:,0],G[:,1]),np.c_[(G[:,2]-t0)/dta,G[:,3]],rcond=None)[0]
        lo,la=J['c']; ex,ey=J['e']; dx,dy=ex/111.32/np.cos(np.radians(la)),ey/111.0
        Q=F(np.array([lo-dx,lo+dx,lo-dx,lo+dx]),np.array([la-dy,la-dy,la+dy,la+dy]))@C
        with rasterio.open(f+'.tiff') as d:
            r0,r1=max(0,int(Q[:,0].min())-30),min(d.height,int(Q[:,0].max())+30); c0,c1=max(0,int(Q[:,1].min())-150),min(d.width,int(Q[:,1].max())+150)
            if r1-r0<60 or c1-c0<300: os.remove(f+'.tiff'); return 'skip'
            z=d.read(1,window=Window(c0,r0,c1-c0,r1-r0)); ty=str(d.dtypes[0]); sh=(d.height,d.width)
        np.savez_compressed(f'out/{b}_{t}.npz',re=z.real.astype('i2'),im=z.imag.astype('i2'),w=np.array([r0,c0,*sh,ix]))
        with gzip.open(f'out/{b}_{t}.xml.gz','wb') as o: o.write(ET.tostring(pr))
        os.remove(f+'.tiff'); os.remove(f+'.xml'); return 'ok'
    except Exception as e: return f'{type(e).__name__} {str(e)[:120]}'
get(J['l'][0][2].replace('.tiff','.xml'),'/tmp/first')
with cf.ThreadPoolExecutor(4) as ex: R=list(ex.map(one,enumerate(J['l'])))
import collections; print(collections.Counter(R))
if R.count('ok')==0: sys.exit(1)
