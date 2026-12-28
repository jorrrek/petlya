// Surveyed centres, independent of the modules that consume these lists.
// Fill the largest holes first, then favour verges. Reserve 3.6 m for the
// plan and another 2.2 m for a mounted circuit. Recheck after map edits.
const centres = [
  [-192,-276], [-276,-206], [112,276], [276,-198], [156,-276], [68,196], [-268,276], [-6,276],
  [276,30], [220,-204], [-276,-60], [152,-30], [-38,128], [-104,-6], [66,-276], [-18,-182],
  [-276,96], [-64,210], [-228,26], [-226,-226], [124,62], [270,-276], [-44,-80], [-166,-48],
  [276,170], [-70,-206], [-276,-124], [-78,-276], [144,-132], [-232,272], [132,-204], [178,-70],
  [-26,248], [216,-276], [102,-40], [-144,64], [-48,-138], [-64,-38], [-118,-276], [-276,18],
  [276,-134], [94,-124], [-74,276], [-276,-268], [106,-276], [276,-74], [42,-210], [134,208],
  [10,76], [-158,-190], [190,90], [162,48], [-232,148], [150,-174], [206,194], [-34,-222],
  [-20,-252], [132,94], [62,-234], [190,-34], [-8,92], [-56,106], [122,-6], [-138,-78],
  [-162,-112], [-42,-166], [-180,240], [-116,-32], [-194,-54], [-220,-28], [-220,-84], [244,-230],
  [216,-80], [92,-182], [252,104], [230,-106], [-170,72], [-246,-44], [-14,8], [70,-206],
  [-174,-168], [148,-236], [-134,264], [120,34], [78,-50], [-82,-230], [-202,-238], [-246,-72],
  [-38,-112], [-232,-252], [-234,56], [122,184], [-242,2], [24,28], [198,-218], [242,-48],
  [-68,-62], [28,-136], [-4,-24], [20,-106], [172,-252], [-156,-214], [-108,-226], [68,-148],
  [100,74], [122,228], [-6,-104], [44,-16], [178,68], [-180,-140], [-102,96], [-28,-62],
  [86,-224], [92,-20], [-138,140], [166,94], [274,92], [-212,46], [-156,118], [16,-230],
  [172,-22], [-188,260], [88,-158], [164,-150], [106,-232], [-200,-74], [126,-184], [74,-122],
  [-60,46], [222,-234], [-28,52], [-142,-156], [-102,14], [102,-142], [144,-6], [4,20],
  [214,174], [-36,-194], [-256,20], [-30,-148], [-90,-20], [-78,16], [64,-36], [260,-60],
  [190,-88], [76,220], [182,166], [12,-264], [132,-24], [-250,-244], [-258,138], [-152,-92],
  [-66,124], [-122,-194], [178,-50], [-20,-272], [108,50], [22,-192], [56,16], [276,-98],
  [-202,-208], [134,-162], [-98,-44], [-116,-86], [-62,-112], [-22,26], [144,150], [-118,44],
  [-210,148], [-182,-190], [236,40], [-220,212], [-22,-16], [214,-146], [276,-232], [182,-186],
  [-234,-186], [-162,176], [86,-276], [82,176], [22,-50], [186,200], [222,76], [-10,60],
];

export const WAY_SCENES = [], WAY_DRESSING = [], WAY_FENCES = [];
export const WAY_SIGNS = [], WAY_BONES = [], WAY_SOLID = [];

const texts = ['Брода нет', 'Колодец высох', 'Мост сгорел', 'Дальше пешком'];
const radii = { Cart: 1.4, Barrel: .4, Crate: .5, Bonfire: 0 };
const trees = ['CommonTree_Dead_3', 'CommonTree_Dead_5', 'Willow_Dead_2'];
const birch = 'BirchTree_Dead_2';

// Local metres, facing south. Missing panels leave stumps and fallen rails.
const plans = {
  camp({ put, stumps }) {
    put('Bonfire', 0, 0);
    stumps([-1.6,-1], [-1.5,1], [1.6,1]);
    put('Crate', 1.5, -1, .4);
  },
  wreck({ put }) {
    put('Cart', -1, -.6, -.5);
    put('Barrel', .7, .7);
    put('Barrel', 1.8, .4);
    put('Barrel', 2.4, 1.7);
  },
  family({ tree, bone }) {
    tree(0, -1.3);
    for (const x of [-1.5,0,1.5]) bone('cross', x, .8, x * .12);
  },
  logging({ stumps, tree }) {
    stumps([-2,-1], [-.6,-1.7], [1,.2], [-2,1.8]);
    tree(2, -1.4);
  },
  boundary({ fence, put }) {
    fence('rail', [[-3,0], [-1,-.2], [1,0], [2.8,1]]);
    put('Crate', -2, 1);
  },
  circle({ rock }) {
    for (let i = 0; i < 7; i++) {
      const a = i * Math.PI * 2 / 8;
      rock(2.35 * Math.sin(a), 2.35 * Math.cos(a), i === 0 ? 1 : i % 2 ? .65 : .32);
    }
  },
  posts({ stumps }) {
    stumps([-3,0], [-1,0], [1,.1], [3,0]);
  },
  drought({ fence, bone }) {
    fence('pale', [[-1.3,-1.5], [1.3,-1.5], [1.3,-.6], [-1.3,-.6], [-1.3,-1.5]]);
    bone('ribs', 0, 1, 1.4);
    bone('skull', 1.6, 1.4);
  },
  warning({ sign }) { sign(texts[WAY_SIGNS.length]); },
  thicket({ put }) {
    for (const [x,z] of [[-2,-1.6], [0,-1.8], [1.6,-1.5], [-1,1.6], [1.4,1.6]]) put(birch, x, z);
  },
  slide({ rock }) {
    rock(-1.6, -1, 1.4);
    rock(1.2, -.7, 1.25);
    rock(.3, 1.6, .8);
    rock(2, 2, .5);
  },
  wake({ put, bone }) {
    put('Crate', -1, 0);
    put('Crate', .1, 0);
    put('Barrel', 1.4, -.3);
    bone('cross', -.6, -1.6);
  },
  shelter({ rock, put }) {
    rock(-1.5, -.9, 1.5);
    rock(1.4, -1, 1.2);
    put('Bonfire', 0, 1.2);
  },
  gate({ fence, bone }) {
    fence('rail', [[-3,0], [-1.9,0], [1.9,0], [3,0]], [1]);
    bone('skull', 2, 1);
  },
  hollow({ tree, bone }) {
    tree(-1.6, 0);
    tree(1.6, -.5);
    bone('ribs', 0, 1);
    bone('skull', -.8, 2.1);
  },
  cairn({ rock, bone }) {
    rock(-1, 0, .9);
    rock(1, .4, .7);
    bone('cross', 0, -1.3);
    bone('skull', -.5, 1.6);
  },
  lastRide({ put, bone }) {
    put('Cart', 0, -1, 1.57);
    bone('ribs', .7, 1.4);
    bone('skull', -1, 1.7);
  },
  vigil({ put, bone }) {
    put(birch, -2, -1);
    put(birch, 2, -1);
    bone('cross', 0, 0);
    bone('cross', 1.4, 1.6, .4);
  },
  pit({ rock, bone }) {
    rock(0, -1.6, 1.3);
    for (const x of [-1.6,0,1.6]) bone('skull', x, 1 - x*x*.2, x);
  },
  remains({ fence, bone }) {
    fence('iron', [[-2,-1], [0,-1], [2,-.5]]);
    bone('ribs', -.5, 1);
  },
};

const grim = ['family','drought','hollow','cairn','lastRide','vigil','pit','remains','wake','gate','thicket','slide'];
let seed = 1871;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const pick = list => list[Math.floor(random() * list.length)];
const round = n => Math.round(n * 100) / 100;

for (const [x,z] of centres) {
  const nearby = WAY_SCENES.filter(p => (p.x-x)**2 + (p.z-z)**2 <= 10000);
  const options = z < -205 ? grim : Object.keys(plans);
  const kind = pick(options.filter(k => !nearby.some(p => p.kind === k) &&
    (k !== 'warning' || WAY_SIGNS.length < texts.length && WAY_SCENES.length >= 46)));
  const id = 'way-' + (WAY_SCENES.length + 1);
  WAY_SCENES.push({ id, x, z, r: 3.6, kind });
  const rot = round(random() * Math.PI * 2), c = Math.cos(rot), s = Math.sin(rot);
  const at = (a,b) => ({ x: +(x+a*c+b*s).toFixed(1), z: +(z-a*s+b*c).toFixed(1) });
  function put(kind, a, b, angle = 0, scale = 1) {
    const size = round(scale * (.91 + .16 * random()));
    const radius = scale < .4 ? 0 : radii[kind] ?? (kind.startsWith('Rock') ? .75 : .42);
    WAY_DRESSING.push({ poi:id, kind, ...at(a,b), rot:round(rot+angle+random()*.2-.1), s:size, r:round(radius*size) });
  }
  function fence(kind, coords, gaps = []) {
    const points = coords.map(([a,b]) => {
      const p = at(a,b);
      return [p.x,p.z];
    });
    WAY_FENCES.push({ id:id+'-fence', kind, points, gaps });
    // As in the county fences, only intact panels block movement.
    const posts = new Set();
    points.slice(1).forEach(([u,v], i) => {
      if (gaps.includes(i)) return;
      const [x,z] = points[i];
      for (let j=0; j<=3; j++) {
        const lerp = (a,b) => +(a+(b-a)*j/3).toFixed(1);
        const p = { x:lerp(x,u), z:lerp(z,v), r:.3 };
        const key = p.x + ',' + p.z;
        if (!posts.has(key)) WAY_SOLID.push(p);
        posts.add(key);
      }
    });
  }
  plans[kind]({
    put, fence,
    stumps: (...p) => fence('rail', p, p.slice(1).map((_,i) => i)),
    tree: (a,b) => put(pick(trees), a,b, random()*6),
    rock: (a,b,size) => put(pick(['Rock_1','Rock_3','Rock_6']), a,b, random()*6, size),
    bone: (kind,a,b,y=0) => WAY_BONES.push({ kind, ...at(a,b), rot:round(rot+y), s:round(.9+random()*.2) }),
    sign(text) {
      WAY_SIGNS.push({ id:id+'-sign', x,z,rot, arms:[{ text,rot }] });
      WAY_SOLID.push({ x,z,r:.2 });
    },
  });
}
