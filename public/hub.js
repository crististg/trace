/**
 * Hub: a t with its square, and three agents in front. Each agent has two
 * ways through. The node under the pointer rises, and the path back to the
 * mark lights behind it.
 */
const {
  Cam, facing, fit, proj, rings, prism, seg, unproj,
  tdone, tset, tval, tween, disposer, mk, pointer, register, solid, put,
} = HL;

const AGENTS = [
  { name: "web", x: -18, y: 14 },
  { name: "local", x: 0, y: 18 },
  { name: "score", x: 18, y: 14 },
];
const LEAVES = [
  { name: "gui", a: 0, s: -1 },
  { name: "mcp", a: 0, s: 1 },
  { name: "api", a: 1, s: -1 },
  { name: "cli", a: 1, s: 1 },
  { name: "index", a: 2, s: -1 },
  { name: "trace", a: 2, s: 1 },
];
const STEM = { x0: -7.2, y0: -2.2, x1: -1.4, y1: 2.2, z0: 0, z1: 24, r: 0.7 };
const ARM = { x0: -1.4, y0: -1.8, x1: 8.4, y1: 1.8, z0: 17.2, z1: 22.4, r: 0.7 };
const DOT = { x0: 1.6, y0: -1.6, x1: 6.4, y1: 1.6, z0: 10.2, z1: 15.2, r: 0.5 };

function leafBox(i) {
  const L = LEAVES[i], A = AGENTS[L.a];
  const x = A.x + L.s * 7.2, y = A.y + 8.4;
  return { x0: x - 2.6, y0: y - 2.6, x1: x + 2.6, y1: y + 2.6, z0: 0, z1: 2, r: 1.1 };
}
function agentBox(i) {
  const A = AGENTS[i];
  return { x0: A.x - 4.2, y0: A.y - 4.2, x1: A.x + 4.2, y1: A.y + 4.2, z0: 0, z1: 3.2, r: 1.4 };
}
function capBox(i) {
  const A = AGENTS[i];
  return { x0: A.x - 2.1, y0: A.y - 2.1, x1: A.x + 2.1, y1: A.y + 2.1, z0: 3.2, z1: 4.8, r: 0.9 };
}
const mid = (b) => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];

function mount({ stage, svg, read }) {
  const bag = disposer();
  const C = Cam(45, 0.5, 6.8);
  fit(C, [[-28, -3, 0], [16, 4, 25], [-28, 28, 8], [28, 28, 8]], 200, 162);
  const P = proj(C), front = facing(C);
  const g = mk("g", {}, svg);
  const draw = (s, b, z, hot) => {
    const [ring, inner] = rings(b.x0, b.y0, b.x1, b.y1, b.r, 0.45);
    put(s, prism(P, front, ring, inner, b.z0 + z, b.z1 + z));
    s.sil.setAttribute("class", hot ? "sil hi" : "sil");
  };

  const guides = [];
  for (let i = 0; i < 9; i++) guides.push(mk("path", { class: "nf dash" }, g));
  const stem = solid(g), arm = solid(g), dot = solid(g);
  const agents = AGENTS.map(() => ({ body: solid(g), cap: solid(g), z: tween(0) }));
  const leaves = LEAVES.map(() => ({ s: solid(g), z: tween(0) }));

  function pose(i) {
    return i < 3 ? agentBox(i) : leafBox(i - 3);
  }
  function dist(i, a) {
    if (a < 0 || i === a) return i === a ? 0 : 3;
    const ai = i < 3 ? i : LEAVES[i - 3].a, aa = a < 3 ? a : LEAVES[a - 3].a;
    if (ai !== aa) return 3;
    return (i < 3 ? 0 : 1) + (a < 3 ? 0 : 1);
  }
  function onPath(i, a) {
    if (a < 0) return false;
    if (i === a) return true;
    return a >= 3 && i === LEAVES[a - 3].a;
  }

  const B = register(stage, (_dt, now) => {
    let moving = false;
    agents.forEach((n, i) => {
      const z = tval(n.z, now);
      draw(n.body, agentBox(i), z, n.hot);
      draw(n.cap, capBox(i), z, n.hot);
      if (!tdone(n.z, now)) moving = true;
    });
    leaves.forEach((n, i) => {
      draw(n.s, leafBox(i), tval(n.z, now), n.hot);
      if (!tdone(n.z, now)) moving = true;
    });
    return moving;
  });
  bag.add(B.unregister);

  const anchor = P(-4.2, 6.2, 0.4);
  function layout(a) {
    const lines = AGENTS.map((A) => [anchor, P(A.x, A.y - 4.2, 0.4)]);
    LEAVES.forEach((L, i) => {
      const A = AGENTS[L.a], b = leafBox(i);
      lines.push([P(A.x + L.s * 3.6, A.y + 4.2, 0.4), P(mid(b)[0], mid(b)[1] - 2.6, 0.4)]);
    });
    lines.forEach((pair, i) => {
      guides[i].setAttribute("d", seg(pair[0], pair[1]));
      const hot = a >= 0 && (i === (a < 3 ? a : LEAVES[a - 3].a) || (a >= 3 && i === a));
      guides[i].setAttribute("class", hot ? "nf hi" : "nf dash");
    });
  }

  let act = -2;
  function setActive(a) {
    if (a === act) return;
    const now = performance.now();
    act = a;
    agents.forEach((n, i) => {
      n.hot = onPath(i, a);
      tset(n.z, a === i ? 3.2 : onPath(i, a) ? 1.4 : 0, now, dist(i, a) * 40);
    });
    leaves.forEach((n, i) => {
      n.hot = onPath(i + 3, a);
      tset(n.z, a === i + 3 ? 5.5 : 0, now, dist(i + 3, a) * 40);
    });
    dot.sil.setAttribute("class", a < 0 ? "sil hi" : "sil");
    layout(a);
    read.textContent = a < 0 ? "rest" : a < 3 ? AGENTS[a].name : LEAVES[a - 3].name;
    B.wake();
  }

  function hit([sx, sy]) {
    let best = -1, bd = 1e9;
    for (let i = 0; i < 9; i++) {
      const b = pose(i);
      const [x, y] = unproj(C, sx, sy, b.z1);
      const [cx, cy] = mid(b);
      const dx = x - cx, dy = y - cy;
      if (Math.abs(dx) > (b.x1 - b.x0) / 2 + 1 || Math.abs(dy) > (b.y1 - b.y0) / 2 + 1) continue;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  draw(stem, STEM, 0, false);
  draw(arm, ARM, 0, false);
  draw(dot, DOT, 0, true);
  setActive(-1);
  bag.add(pointer(stage, { move: (p) => setActive(hit(p)), leave: () => setActive(-1) }));
  bag.add(() => svg.replaceChildren());
  return { set: () => {}, destroy: bag.dispose };
}

hairline({
  name: "hub",
  means: "Three agents leave the mark. The node under the pointer lights the way back.",
  rules: [1, 2, 4, 10],
  range: [4, 9, 15],
  tour: [[77, 149], [140, 180], [250, 170], null],
  mount,
});
