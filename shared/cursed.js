// North is up. Local plans are in metres from the cache.
export const CURSED_DRESSING = [], CURSED_FENCES = [], CURSED_GIBBETS = [];
export const CURSED_SIGNS = [], CURSED_BONES = [], CURSED_WAKES = [];
export const CURSED_SITES = [], CURSED_STASHES = [], CURSED_SPAWNS = [];
export const CURSED_TRAILS = [], CURSED_LANES = [];
const round = n => Math.round(n * 10) / 10;

function put(poi, kind, x, z, s = 1, rot = 0) {
  const radius = kind.startsWith('Rock') ? .75 :
    ({ Cart: 1, Barrel: .4, Crate: .5, Bonfire: 0 })[kind] ?? .42;
  CURSED_DRESSING.push({ poi, kind, x, z, s, rot, r: round(radius * s) });
}

function fence(id, corners, kind = 'rail') {
  const points = [corners[0]];
  for (const [x, z] of corners.slice(1)) {
    const [a, b] = points.at(-1);
    const n = Math.ceil(Math.hypot(x - a, z - b) / 3);
    for (let i = 1; i <= n; i++) points.push([round(a + (x-a)*i/n), round(b + (z-b)*i/n)]);
  }
  CURSED_FENCES.push({ id, kind, points, gaps: [] });
}

function stash(id, x, z, hint, rank = 2) {
  CURSED_STASHES.push({ id, x, z, hint, rank, face: 0, look: rank === 3 ? 'chest' : 'grave' });
}

function pack(id, x, z, kind) {
  const dead = kind === 'dead';
  CURSED_SPAWNS.push({ id, x, z, kind, when: dead ? 'night' : 'day', r: 7,
    count: dead ? [4, 6] : kind === 'brute' ? [1, 1] : [3, 5] });
}

const north = -251;
function site(id, name, x, hint, rim, foot, kind) {
  const local = ([a,b]) => [x+a, north+b];
  const heart = [x,north], ways = [[-17,0],[17,0],[0,17]].map(local);
  CURSED_SITES.push({ id, name, x, z: north, r: 17, ways, heart });
  stash(id, ...heart, hint, 3);
  pack(id+'-watch', x+7, north-1.5, kind);
  pack(id+'-lost', x, north+7, 'dead');
  fence(id+'-back', [[-15,-5], ...rim, [15,-5]].map(local), 'pale');
  for (const d of [-1,1]) {
    fence(id+d, [[15,5], ...foot, [5,15]].map(([a,b]) => local([a*d,b])));
  }
  // A blind turn inside the west gate. Leave the southern run straight.
  put(id, 'Rock_6', x-6, north, 3.4, 1.3);
  return (model, points, scale = 1) => {
    for (const [a,b,rot] of points) put(id, model, x+a, north+b, scale, rot);
  };
}

const train = site('train','Последний обоз',-138,'Телеги встали неполным кругом.',
  [[-10,-13],[0,-17],[10,-13]], [[11,12]], 'bandits');
train('Cart', [[-10,-5,.5],[-6,-9,1],[0,-11,1.6],[6,-9,2],[10,-5,2.7],
  [11,0],[10,5,.5],[6,9,1],[-6,9,2],[-10,5,2.7],[-11,0]]);
train('Barrel', [[-8,6],[-7,5],[8,-4]]);
train('Bonfire', [[1,-5]]);

const bog = site('bog','Чёрная заводь',-52,'Ивы тянутся вдоль двух берегов.',
  [[-14,-14],[-5,-15],[7,-10],[15,-10]], [[12,8],[12,15]], 'brute');
bog('Willow_Dead_4', [[-12,3],[-11,-2],[-10,-7],[-6,-11],[-1,-10],[4,-7],[9,-6]], 1.7);
bog('Willow_Dead_2', [[-9,5],[-6,10],[6,11],[8,6],[11,2],[12,-3]], 1.4);
bog('Rock_3', [[-5,-6],[5,-3]], 1.8);
bog('Cart', [[-4.5,4,2.4]]);

const street = site('street','Пустая улица',34,'Два ряда камней вместо домов.',
  [[-15,-12],[15,-12]], [[15,15]], 'bandits');
for (const side of [-1,1]) {
  street('Rock_4', [-9,-3,2,9].map(b => [side*9.5,b,side*b/4]), 1.8);
  street('Rock_1', [[side*4.6,-5.5],[side*4.6,5.5]], 2);
}
street('Crate', [[0,-10],[6,-3],[4.5,-2.5],[-6,3.6]]);
export const CURSED_WIRES = [{ id: 'street', posts: [-260,-250,-239].map((z,i) =>
  ({ x: 46.5, z, lean: .1, dir: i, state: i === 2 ? 'snapped' : 'whole' })) }];

const wood = site('sentence','Приговор',124,'Три петли висят над одной могилой.',
  [[-6,-7],[0,-17],[6,-5.5]], [[8,10]], 'bandits');
wood('BirchTree_Dead_2', [[-13,-3],[-8.5,-4],[-4,-5],[0,-9],[4,-5],[8.5,-4],[13,-3]], 1.4);
wood('CommonTree_Dead_5', [[-11,2],[-7,6],[-5,11],[5,11],[7,6],[11,2]], 1.8);
for (const a of [-4,0,4]) CURSED_GIBBETS.push({ x: 124+a, z: -254.6, rot: 0, s: 1.2, body: !!a });

const rout = site('rout','Разгром',206,'Две колонны разбиты у пролома.',
  [[-15,-16],[-4,-9],[6,-16],[15,-11]], [[15,10],[6,10]], 'brute');
rout('Cart', [[-12,-11,.7],[-8,-8,.7],[-4,-5,.7],[1,-4.5,.9],[5,1,.8],[9,4,.6],[13,7,.7],
  [10,-8,2.4],[6,-5,2.4],[2,-9,2.4],[-6,4,2.4],[-10,7,2.4]]);
rout('Crate', [[-2,-7],[8,0],[10,0]]);
rout('Barrel', [[-11,2],[-12,3]]);
rout('Bonfire', [[-9,-4],[10,-4]]);

// Fork before each ambush. Patrols take the far bank on the return.
function fork(x, guard, south, kind) {
  const i = CURSED_TRAILS.length;
  const id = 'cut-'+(i+1);
  const west = CURSED_SITES[i].ways[1], east = CURSED_SITES[i+1].ways[0];
  const upper = [west,[x,-268],east], lower = [west,...south,east];
  CURSED_LANES.push(upper,lower);
  const points = [];
  for (const line of [upper,lower.toReversed()]) {
    for (let i = 1; i < line.length; i++) {
      const [a,b] = line[i-1], [c,d] = line[i];
      points.push([a,b]);
      if (Math.hypot(c-a,d-b) > 25) points.push([(a+c)/2,(b+d)/2]);
    }
  }
  CURSED_TRAILS.push({ id, points, loop: true, kind, count: kind === 'dead' ? 5 : 3,
    when: kind === 'dead' ? 'night' : 'day' });
  if (x !== -95) put(id,'Rock_6',x,north,3.4);
  const [a,b] = i === 0 ? [-106,-233] : south[0];
  put(id,'Rock_3',a,b-8,2.2,i);
  put(id,'Rock_4',x,-260,2.6,1);
  put(id,'Cart',x+4,-259,1,1.2);
  put(id,'CommonTree_Dead_3',x-4,-258,1.6);
  stash(id+'-grave',x-1,-257,'К югу от валуна у брошенной телеги.');
  pack(id+'-guard',x,-265,guard);
}
fork(-95,'dead',[[-110,-235],[-91,-232]],'bandits');
fork(-9,'brute',[[-9,-234]],'dead');
fork(77,'bandits',[[77,-233],[99,-234],[102,-243]],'dead');
fork(163,'dead',[[163,-235]],'bandits');

for (const x of [-224, -185, 238]) {
  const id = 'burial-'+x;
  stash(id,x,-248,'За тремя крестами у сухого дерева.');
  put(id,'CommonTree_Dead_1',x,-251,1.6);
  for (const a of [-2,0,2]) CURSED_BONES.push({ x:x+a, z:-246, kind:'cross', rot:a/10, s:1 });
}

// Leave the old cross-border patrols intact between the marked passes.
for (const x of [-138,8,206]) {
  const id = 'pass-'+x;
  CURSED_SIGNS.push({ id, x:x-4.5, z:-186, rot:0, arms:[{ text:'Проклятые земли', rot:0 }] });
  CURSED_GIBBETS.push({ x:x+5, z:-187, rot:0, s:1.3, body:true });
  CURSED_BONES.push({ x:x-3, z:-188, rot:1, s:1, kind:'skull' });
  for (const d of [-1,1]) fence(id+d, [[x+d*5,-209],[x+d*6,-202],[x+d*9,-196]]);
}
for (const x of [-243,-201,-102,-64,49,91,158,255]) {
  CURSED_WAKES.push({ x,z:-193 });
  for (const d of [-1,1]) put('shelter','Rock_6',x+d*3.5,-193.5,3.3,d);
}

// Seed 1871. Trim individual scatter centres, including the lane shoulders.
export const CURSED_CLEAR = [
  [28.1, -248.6], [151.5, -255.5], [-71.5, -250.8], [-44.4, -239.2], [-26.4, -255.4],
  [79, -235.5], [100.1, -235.9], [54.9, -253.1], [221.6, -242.9], [185.5, -251.5],
  [199.9, -238.5], [-118.6, -246.9], [114.7, -247.2], [-38.3, -248], [63.1, -238.7],
  [-96, -269.4], [-51.7, -244.2], [-104, -197.3], [-133.8, -188.5], [176.1, -255.6],
  [257.4, -192.7], [-144.7, -261.1], [-114.7, -245.3], [201.1, -186.7], [15.4, -197.1],
].map(([x,z]) => ({ x, z, r: .2 }));
