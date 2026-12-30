"""Derive paths for orientation. The seven pinned Natural Earth ZIPs are public domain.
Run python -B tools/region.py INPUT_DIRECTORY NEW_JS_PATH. Only stdlib is used.
https://naturalearth.s3.amazonaws.com/10m_{physical|cultural}/ne_10m_{name}.zip
"""
from hashlib import sha256
from pathlib import Path
from struct import unpack_from,iter_unpack
from zipfile import ZipFile
import sys, json

# Filename, SHA-256. Pin BEFORE opening compressed input. Never extract members to disk.
sources={
 'land':('land','E547D749445EAA0964ABA76738090EC88F5E63C4585122170F98C67A7EA922DC'),
 'shore':('coastline','BFA04CDBCBEF07EF90DFCA1DABB48062ECA29900A113DF0F389303E255484017'),
 'countries':('admin_0_boundary_lines_land','16EAD035F539C8B6C23650C5845D86AD3556553E7456BDF9B4730210F26AACBE'),
 'provinces':('admin_1_states_provinces_lines','86ACD56CE6C0E47F5FA79725591533B5766F26D6ED1437B086F2B8D4028FE456'),
 'rivers':('rivers_lake_centerlines','DED71B01870855CCFE19B51F2EC14C9BB48FAE23C0E9F3C11974D426433B5C38'),
 'roads':('roads','880B235383A1E1CCF33F4EA6F82B6755A2FFBCE07E3974E412B43E88FE954AE9'),
 'lakes':('lakes','0803A06F9C3CB4671D89B68C48B142AAD9366BA40F665245E12A913FBC61722A')}
def check(ok):
    if not ok: raise ValueError('Unexpected geographic input')

def parts(path,key):
    name,digest=sources[key]
    file=path/(name+'.zip')
    check(file.stat().st_size<16*1024**2 and sha256(file.read_bytes()).hexdigest().upper()==digest)
    with ZipFile(file) as z:
        def read(suffix):
            member=z.getinfo('ne_10m_'+name+suffix)
            check(member.file_size<64*1024**2)
            return z.read(member)
        db=read('.dbf')
        shape=read('.shp')
        version=read('.VERSION.txt').strip().decode('ascii')
    n,h,k=unpack_from('<IHH',db,4)
    lengths=[db[i+16] for i in range(32,h-1,32)]
    print(key,version,n)
    pos=100
    for row in range(n):
        idx,size=unpack_from('>II',shape,pos)
        off=pos+8
        pos=off+size*2
        if size==2:
            check(idx==row+1 and unpack_from('<i',shape,off)[0]==0) # ESRI Null Shape
            continue
        kind,l,b,r,t,np,nv=unpack_from('<i4dii',shape,off)
        check(idx==row+1 and kind in [3,5] and 1<=np<=nv<=2000000 and off+44+4*np+16*nv==pos)
        if r<29 or l>63 or b>45 or t<19: continue
        def field(index):
            at=h+row*k+1+sum(lengths[:index])
            return db[at:at+lengths[index]].strip(b'\0 ')
        if key=='roads' and field(2)!=b'Major Highway': continue
        if key=='rivers' and int(field(1))>7: continue
        cuts=[*unpack_from('<'+str(np)+'i',shape,off+44),nv]
        start=off+44+4*np
        for i,j in zip(cuts,cuts[1:]):
            check(0<=i<j<=nv)
            points=list(iter_unpack('<dd',shape[start+i*16:start+j*16]))
            if max(p[0] for p in points)<29 or min(p[0] for p in points)>63 or max(p[1] for p in points)<19 or min(p[1] for p in points)>45:continue
            yield points,kind==5

def clip(points,closed):
    # Intersect sequentially with four half planes. Retain a one degree drawing margin.
    chains=[points]
    for axis,edge,sign in [(0,29,1),(0,63,-1),(1,19,1),(1,45,-1)]:
        next_parts=[]
        for chain in chains:
            out=[]
            prev=chain[-1] if closed else chain[0]
            for cur in chain:
                here=(cur[axis]-edge)*sign>=0
                before=(prev[axis]-edge)*sign>=0
                if here!=before:
                    f=(edge-prev[axis])/(cur[axis]-prev[axis])
                    out.append(tuple(a+(b-a)*f for a,b in zip(prev,cur)))
                    if not here and not closed:
                        if len(out)>1: next_parts.append(out)
                        out=[]
                if here:out.append(cur)
                prev=cur
            if len(out)>1: next_parts.append(out)
        chains=next_parts
    return chains

def simplify(points,tol):
    # Iterative Douglas-Peucker with distance to the segment, not the infinite line.
    last=len(points)-1
    todo=[(0,last)]
    keep={0,last}
    while todo:
        i,j=todo.pop()
        x,y=points[i]
        a,b=points[j][0]-x,points[j][1]-y
        length=a*a+b*b or 1
        best,split=tol*tol,None
        for k in range(i+1,j):
            dx,dy=points[k][0]-x,points[k][1]-y
            ratio=min(1,max(0,(dx*a+dy*b)/length))
            distance=(dx-ratio*a)**2+(dy-ratio*b)**2
            if distance>best:best,split=distance,k
        if split is not None:
            keep.add(split)
            todo.extend([(i,split),(split,j)])
    return [points[i] for i in sorted(keep)]

def build(root):
    output={}
    for key in sources:
        paths=[]
        for pts,closed in parts(root,key):
            for line in clip(pts,closed):
                coords=[]
                for x,y in simplify(line,.004 if key in ['shore','land','countries'] else .008):
                    check(28.999<=x<=63.001 and 18.999<=y<=45.001)
                    pair=str(round(1000*(x-30)))+','+str(round(1000*(44-y)))
                    if not coords or coords[-1]!=pair:coords.append(pair)
                if len(coords)>(2 if closed else 1):paths.append('M'+' '.join(coords)+('Z' if closed else ''))
        check(len(paths)>0)
        output[key]=''.join(paths)
        print('segments',len(paths),'characters',len(output[key]))
    return output
if __name__=='__main__':
    data=build(Path(sys.argv[1]))
    with Path(sys.argv[2]).open('x',encoding='utf8',newline='\n') as dst:
        dst.write('// Derived Natural Earth 1:10m geometry. Public domain. Versions and SHA-256 in tools/region.py\n')
        dst.write('export const region='+json.dumps(data,separators=(',',':'))+'\n')
