import os,json,re,requests
T=os.environ['EARTHDATA_TOKEN'].strip(); A={'Authorization':'Bearer '+T}
def c(x): return re.sub(r'\s+',' ',re.sub(r'<[^>]+>',' ',x.replace(T,'***')))[:300]
I='BO_n7nTIlMljdvU6kRRB3g'
r=requests.post('https://urs.earthdata.nasa.gov/oauth/tokens/user?client_id='+I,data={'token':T}); print('check',r.status_code,sorted(r.json()) if r.ok else c(r.text))
r=requests.get(f'https://urs.earthdata.nasa.gov/oauth/authorize?client_id={I}&response_type=code&redirect_uri=https://auth.asf.alaska.edu/login&app_type=401',headers=A,allow_redirects=False); print('auth',r.status_code,r.headers.get('www-authenticate'),c(r.text))
u=json.load(open('list.json'))['a1']['l'][0][2].split('/')[3]
for h in('sentinel1.asf.alaska.edu/SLC/SA','datapool.asf.alaska.edu/SLC/SA'):
    r=requests.get(f'https://{h}/{u}.zip',headers={**A,'Range':'bytes=0-99'},allow_redirects=False); print(h,r.status_code,(r.headers.get('location')or'').split('?')[0][:120],c(r.text) if r.status_code>399 else '')
    if r.status_code in(302,303,307):
        q=requests.get(r.headers['location'],headers={'Range':'bytes=0-99',**(A if 'asf.alaska.edu' in r.headers['location'].split('/')[2] or 'earthdata' in r.headers['location'].split('/')[2] else {})},allow_redirects=False); print(' then',q.status_code,(q.headers.get('location')or'').split('?')[0][:120],q.headers.get('content-range'))
