import pandas as pd, ast, json, sys
d=pd.read_csv(sys.argv[1])
def num(s):
    if pd.isna(s): return None
    s=str(s).strip()
    m=1
    if s.endswith('K'): m=1000; s=s[:-1]
    if s.endswith('M'): m=1e6; s=s[:-1]
    try: return int(round(float(s)*m))
    except: return None
def lst(s):
    try: return list(dict.fromkeys(ast.literal_eval(s)))
    except: return []
d['date']=pd.to_datetime(d['Release Date'],format='%b %d, %Y',errors='coerce')
print('bad dates', d['date'].isna().sum(), d.loc[d['date'].isna(),'Release Date'].unique()[:5])
d=d.drop_duplicates(subset=['Title','Release Date'])
out=[]
for _,r in d.iterrows():
    out.append(dict(t=r['Title'], d=r['date'].strftime('%Y-%m-%d') if pd.notna(r['date']) else None,
      tm=lst(r['Team']), g=lst(r['Genres']), r=None if pd.isna(r['Rating']) else float(r['Rating']),
      tl=num(r['Times Listed']), nr=num(r['Number of Reviews']), p=num(r['Plays']), pg=num(r['Playing']),
      b=num(r['Backlogs']), w=num(r['Wishlist']), s=(str(r['Summary'])[:400] if pd.notna(r['Summary']) else '')))
print(len(out))
open(sys.argv[2],'w',encoding='utf-8').write('window.GAMES='+json.dumps(out,ensure_ascii=False,separators=(',',':'))+';')
from collections import Counter
print(Counter(g for o in out for g in o['g']).most_common())
print(Counter(o['d'][:4] for o in out if o['d']).most_common()[:5], min(o['d'] for o in out if o['d']), max(o['d'] for o in out if o['d']))
print(sum(1 for o in out if o['r'] is None))
