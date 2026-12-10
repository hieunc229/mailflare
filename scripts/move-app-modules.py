#!/usr/bin/env python3
"""One-off: move core modules used by exactly one app into that app's package (src/system/<path under src>) and rewrite imports.
Run from repo root with the ownership map from the analysis (own.json)."""
import json,os,re,sys,subprocess
own=json.load(open(sys.argv[1]))
root='.'
HOST='@mailflare/plugin-sdk/host/'
def dest(f): return f"packages/plugin-app-{own[f]}/src/system/{f[4:]}"
moved={f:dest(f) for f in own}
S=set()
for dp,dn,fn in os.walk('src'):
    for f in fn:
        if f.endswith(('.ts','.tsx')): S.add(os.path.join(dp,f))
def res(base):
    for suf in ['','.ts','.tsx','/index.ts','/index.tsx','.d.ts']:
        if base+suf in S: return base+suf
IMP=re.compile(r'''((?:from\s+|import\(\s*|import\s+|export\s+\*\s+from\s+))(["'])([^"']+)\2''')
def rel(frm,to):
    r=os.path.relpath(to,os.path.dirname(frm))
    r=re.sub(r'(/index)?\.(tsx?|d\.ts)$','',r) if not to.endswith('.d.ts') else re.sub(r'\.d\.ts$','',r)
    if not r.startswith('.'): r='./'+r
    return r
def src_of(spec,file):
    """Resolve specifier to an old-location src path, or None."""
    if spec.startswith('@/'): return res('src/'+spec[2:])
    if spec.startswith(HOST): return res('src/'+spec[len(HOST):])
    if spec.startswith('.'):
        # file may be old (src) path; resolve relative to its OLD location
        return res(os.path.normpath(os.path.join(os.path.dirname(file),spec)))
    return None
def host_spec(t):  # t = src path
    return HOST+re.sub(r'(/index)?\.(tsx?)$','',t[4:]) if not t.endswith('.d.ts') else HOST+t[4:-5]
def rewrite(text,old_file,new_file):
    def sub(m):
        lead,q,spec=m.groups()
        t=src_of(spec,old_file)
        if not t: return m.group(0)
        if t in moved:
            if moved[t].split('/')[1]==new_file.split('/')[1] if new_file.startswith('packages/') else False:
                return f"{lead}{q}{rel(new_file,moved[t])}{q}"
            return m.group(0)
        # target stays in core
        if new_file.startswith('packages/'):
            return f"{lead}{q}{host_spec(t)}{q}"
        return m.group(0)
    return IMP.sub(sub,text)
# 1. rewrite moved files (content from old location), write to new, git mv
for old,new in moved.items():
    text=open(old).read()
    out=rewrite(text,old,new)
    os.makedirs(os.path.dirname(new),exist_ok=True)
    open(new,'w').write(out)
    subprocess.check_call(['git','rm','-q','-f',old])
# 2. rewrite importers in app packages (host specifiers pointing at moved modules, and sibling relatives unchanged)
for dp,dn,fn in os.walk('packages'):
    dn[:]=[d for d in dn if d not in('node_modules','host')]
    for f in fn:
        if not f.endswith(('.ts','.tsx')): continue
        p=os.path.join(dp,f)
        if p in moved.values(): continue
        text=open(p).read()
        def sub(m):
            lead,q,spec=m.groups()
            if spec.startswith(HOST):
                t=res('src/'+spec[len(HOST):])
                if t in moved:
                    return f"{lead}{q}{rel(p,moved[t])}{q}"
            return m.group(0)
        out=IMP.sub(sub,text)
        if out!=text: open(p,'w').write(out)
json.dump(moved,open('/private/tmp/claude-501/s/582564168703/scratchpad/moved.json','w'))
print(len(moved),'moved')
