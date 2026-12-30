import json
src = open(r'C:\Users\noah\Documents\Strata\Workspace\siege-fps\assets-data.js', encoding='utf-8').read()
bad = 0
for line in src.splitlines():
    line = line.strip()
    if not line.startswith('"'):
        continue
    i = line.index(': ')
    wid = line[1:i - 2]
    body = line[i + 2:].rstrip(',')
    d = json.loads(body)
    miss = [p.get('n') for p in d.get('parts', []) if 'c' not in p]
    if miss:
        bad += 1
        print(wid, miss)
print('models missing colors:', bad)