// The measuring tools, their shot guides and diagrams. Ported from Tapeline's Calc.kt and ToolDiagram.kt.

export const TOOLS = [
  { id: 'DISTANCE', title: 'Distance', inputs: ['Length'], hint: 'One shot.' },
  { id: 'SUM', title: 'Add up', inputs: [], hint: 'Each shot adds to the total. Good for runs of flats or baseboard.' },
  { id: 'SUBTRACT', title: 'Difference', inputs: ['First', 'Second'], hint: 'First minus second.' },
  { id: 'AREA', title: 'Area', inputs: ['Length', 'Width'], hint: 'Floor, wall or flat area, with perimeter.' },
  { id: 'VOLUME', title: 'Volume', inputs: ['Length', 'Width', 'Height'], hint: 'Room volume, floor and wall area.' },
  { id: 'WALLS', title: 'Wall area', inputs: [], hint: "Shoot each wall's width, then the height last, and save." },
  { id: 'TRIANGLE', title: 'Triangle', inputs: ['Side A', 'Side B', 'Side C'], hint: 'Area of a triangle from its three sides.' },
  { id: 'HEIGHT_2PT', title: 'Height, 2 shots', inputs: ['Level shot', 'Shot to the top'], hint: 'Stand level with the base. Shoot level to the wall, then up to the top.' },
  { id: 'HEIGHT_3PT', title: 'Height, 3 shots', inputs: ['Shot to the top', 'Level shot', 'Shot to the bottom'], hint: "For tall things whose base you can't reach level, like a grid or a truss." },
  { id: 'CIRCLE', title: 'Circle', inputs: ['Diameter'], hint: 'Circumference and area from a diameter.' },
  { id: 'CYLINDER', title: 'Cylinder', inputs: ['Diameter', 'Height'], hint: 'Volume of a column or drum, and what it takes to wrap it.' },
  { id: 'TRIANGLE_BH', title: 'Triangle, base and height', inputs: ['Base', 'Height'], hint: 'Area of a gable or a triangular flat.' },
  { id: 'TRAPEZOID', title: 'Trapezoid', inputs: ['Bottom', 'Top', 'Height'], hint: 'Area of a wall or flat whose top and bottom are different lengths.' },
  { id: 'DIAGONAL', title: 'Diagonal', inputs: ['Width', 'Depth'], hint: 'What corner to corner should measure when a frame or platform is square.' },
  { id: 'SLOPE', title: 'Slope', inputs: ['Rise', 'Run'], hint: 'Angle, percent and 1-in-something for a rake or ramp.' },
  { id: 'HEIGHT_ANGLE', title: 'Height from an angle', inputs: ['Shot to the top', 'Angle'], kinds: ['length', 'angle'], hint: 'One sloping shot and its angle. Your phone can read the angle.' },
  { id: 'TWO_POINTS', title: 'Between two points', inputs: ['Shot to the first point', 'First angle', 'Shot to the second point', 'Second angle'], kinds: ['length', 'angle', 'length', 'angle'], hint: "Gap between two points above each other that you can't reach, from one spot." },
];

export const toolById = (id) => TOOLS.find((t) => t.id === id);
export const isOpen = (tool) => tool.inputs.length === 0;
/** 'length' (mm) or 'angle' (degrees above level, negative below) for one of a tool's inputs. */
export const inputKind = (tool, i) => tool?.kinds?.[i] || 'length';

const len = (label, mm) => ({ kind: 'length', label, v: mm });
const area = (label, mm2) => ({ kind: 'area', label, v: mm2 });
const vol = (label, mm3) => ({ kind: 'volume', label, v: mm3 });
const angle = (label, deg) => ({ kind: 'angle', label, v: deg });
const text = (label, t) => ({ kind: 'text', label, v: t });
const RAD = Math.PI / 180;
const badAngle = (a) => !(Math.abs(a) < 90);
const problem = (label) => ({ kind: 'problem', label });

/** The other leg of a right triangle, or null when the hypotenuse isn't the longest side. */
export const leg = (hyp, side) => (hyp <= side ? null : Math.sqrt(hyp * hyp - side * side));

/** Results for a tool's shots (mm), main result first. Empty while shots are still missing. */
export function results(tool, mm) {
  if (!isOpen(tool) && mm.length < tool.inputs.length) return [];
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  switch (tool.id) {
    case 'DISTANCE': return [len('Distance', mm[0])];
    case 'SUM': return mm.length ? [len('Total', sum(mm)), len('Average', sum(mm) / mm.length)] : [];
    case 'SUBTRACT': return [len('Difference', mm[0] - mm[1])];
    case 'AREA': return [area('Area', mm[0] * mm[1]), len('Perimeter', 2 * (mm[0] + mm[1]))];
    case 'VOLUME': return [vol('Volume', mm[0] * mm[1] * mm[2]), area('Floor', mm[0] * mm[1]), area('Walls', 2 * (mm[0] + mm[1]) * mm[2])];
    case 'WALLS': {
      if (mm.length < 2) return [];
      const widths = mm.slice(0, -1), height = mm[mm.length - 1];
      return [area('Wall area', sum(widths) * height), len('Total width', sum(widths)), len('Height', height)];
    }
    case 'TRIANGLE': {
      const [a, b, c] = mm;
      const s = (a + b + c) / 2;
      const sq = s * (s - a) * (s - b) * (s - c);
      return sq <= 0 ? [problem("Those sides don't make a triangle")] : [area('Area', Math.sqrt(sq)), len('Perimeter', a + b + c)];
    }
    case 'HEIGHT_2PT': {
      const h = leg(mm[1], mm[0]);
      return h == null ? [problem('The shot to the top must be longer than the level shot')] : [len('Height', h)];
    }
    case 'HEIGHT_3PT': {
      const up = leg(mm[0], mm[1]), down = leg(mm[2], mm[1]);
      return up == null || down == null ? [problem('The angled shots must be longer than the level shot')]
        : [len('Height', up + down), len('Above level', up), len('Below level', down)];
    }
    case 'CIRCLE': return [area('Area', (Math.PI * mm[0] * mm[0]) / 4), len('Circumference', Math.PI * mm[0])];
    case 'CYLINDER': {
      const base = (Math.PI * mm[0] * mm[0]) / 4, round = Math.PI * mm[0];
      return [vol('Volume', base * mm[1]), area('Wrap around', round * mm[1]), len('Circumference', round), area('End', base)];
    }
    case 'TRIANGLE_BH': return [area('Area', (mm[0] * mm[1]) / 2)];
    case 'TRAPEZOID': return [area('Area', ((mm[0] + mm[1]) / 2) * mm[2]), len('Average width', (mm[0] + mm[1]) / 2)];
    case 'DIAGONAL': return [len('Diagonal', Math.hypot(mm[0], mm[1]))];
    case 'SLOPE': return [
      angle('Angle', Math.atan2(mm[0], mm[1]) / RAD), text('Slope', `1 in ${trim(mm[1] / mm[0], 2)}`),
      text('Grade', `${trim((mm[0] / mm[1]) * 100, 1)}%`), len('Along the slope', Math.hypot(mm[0], mm[1])),
    ];
    case 'HEIGHT_ANGLE': {
      const [d, a] = mm;
      if (badAngle(a)) return [problem('The angle must be less than 90°')];
      const h = d * Math.sin(a * RAD);
      return [len(h < 0 ? 'Drop' : 'Height', Math.abs(h)), len('Straight across', d * Math.cos(a * RAD))];
    }
    case 'TWO_POINTS': {
      const [d1, a1, d2, a2] = mm;
      if (badAngle(a1) || badAngle(a2)) return [problem('The angles must be less than 90°')];
      const up = Math.abs(d1 * Math.sin(a1 * RAD) - d2 * Math.sin(a2 * RAD));
      const out = Math.abs(d1 * Math.cos(a1 * RAD) - d2 * Math.cos(a2 * RAD));
      return [len('Between them', Math.hypot(up, out)), len('Up and down', up), len('In and out', out)];
    }
    default: return [];
  }
}

const trim = (v, digits) => String(Number(v.toFixed(digits)));

/** Where to put the measure and where to shoot, for each shot of a tool. */
export function shotGuide(tool, i) {
  switch (tool.id) {
    case 'DISTANCE': return 'Put the back of the measure against one surface and shoot to the other.';
    case 'SUM': return 'Shoot each piece end to end, one after another. Every shot adds to the total.';
    case 'SUBTRACT': return i === 0 ? 'Shoot to the farther surface.' : 'Without moving the measure, shoot to the nearer surface.';
    case 'AREA': return i === 0 ? 'Back of the measure flat on one wall, shoot to the wall opposite.' : 'Now do the same the other way: back on a side wall, shoot across to the far side.';
    case 'VOLUME': return ['Back of the measure flat on one wall, shoot to the wall opposite.', 'Back on a side wall, shoot across to the far side.', 'Set the measure flat on the floor and shoot straight up to the ceiling.'][Math.min(i, 2)];
    case 'WALLS': return 'Shoot each wall corner to corner. Make the floor-to-ceiling height your last shot, then save.';
    case 'TRIANGLE': return ['Shoot along the first side, corner to corner.', 'From that corner, shoot along the second side.', 'Then shoot the third side back to where you started.'][Math.min(i, 2)];
    case 'HEIGHT_2PT': return i === 0 ? 'Set the measure on the floor, level with the base, and shoot straight across to the foot of the wall.' : 'Keep the back edge in the same spot, tilt up, and shoot the top.';
    case 'HEIGHT_3PT': return ['From a tripod or a steady spot, shoot the top.', 'Without moving the measure, shoot dead level so the beam hits square on.', 'Still without moving it, tilt down and shoot the bottom.'][Math.min(i, 2)];
    case 'CIRCLE': return 'Shoot straight across the widest part, through the center.';
    case 'CYLINDER': return i === 0 ? 'Shoot straight across the widest part, through the center.' : 'Shoot from one end to the other.';
    case 'TRIANGLE_BH': return i === 0 ? 'Shoot along the base, corner to corner.' : 'Shoot from the base straight up to the point.';
    case 'TRAPEZOID': return ['Shoot along the bottom.', 'Shoot along the top.', 'Shoot straight up from the bottom to the top.'][Math.min(i, 2)];
    case 'DIAGONAL': return i === 0 ? 'Shoot the width of the frame.' : 'Shoot the depth. Then check both diagonals against the answer.';
    case 'SLOPE': return i === 0 ? 'Shoot the height difference between the low end and the high end.' : 'Shoot level along the floor from the low end to under the high end.';
    case 'HEIGHT_ANGLE': return i === 0 ? 'Set the measure level with the base, tilt it up and shoot the top.' : 'Without moving the measure, lay the phone flat along it, or type the angle.';
    case 'TWO_POINTS': return ['From one steady spot, shoot the first point.', 'Without moving the measure, lay the phone flat along it, or type the angle.', 'From the same spot, turn to the second point and shoot it.', 'Lay the phone along the measure again. Below level is a minus angle.'][Math.min(i, 3)];
    default: return '';
  }
}

// ---------- diagrams (SVG, 300 × 170) ----------

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

class Svg {
  constructor(next) { this.next = next; this.parts = []; }
  add(s) { this.parts.push(s); }
  beamClass(n) {
    if (this.next == null) return 'beam';
    if (n - 1 === this.next) return 'waiting';
    return n - 1 < this.next ? 'beam' : 'dim';
  }
  line(x1, y1, x2, y2, cls = 'st', w = 2) { this.add(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${cls}" stroke-width="${w}"/>`); }
  box(x, y, w, h) { this.add(`<rect x="${x}" y="${y}" width="${w}" height="${h}" class="box"/>`); }
  floor(y, x1 = 8, x2 = 292) {
    this.line(x1, y, x2, y);
    for (let x = x1 + 4; x < x2; x += 12) this.line(x, y, x - 6, y + 6, 'st', 1);
  }
  meter(x, y, deg) {
    this.add(`<g transform="rotate(${deg.toFixed(1)} ${x} ${y})"><rect x="${x}" y="${y - 4}" width="16" height="8" rx="2" class="meter"/><circle cx="${x + 14}" cy="${y}" r="1.6" class="lens"/></g>`);
  }
  shot(n, x1, y1, x2, y2, { drawMeter = true, badgeAt = 0.5 } = {}) {
    const cls = this.beamClass(n);
    const w = this.next != null && n - 1 === this.next ? 2.6 : 1.8;
    const ang = Math.atan2(y2 - y1, x2 - x1);
    if (drawMeter) this.meter(x1, y1, (ang * 180) / Math.PI);
    const start = drawMeter ? 17 : 0;
    const L = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / L, uy = (y2 - y1) / L;
    this.add(`<line x1="${x1 + ux * start}" y1="${y1 + uy * start}" x2="${x2 - ux * 2}" y2="${y2 - uy * 2}" class="ray ${cls}" stroke-width="${w}" stroke-dasharray="6 4"/>`);
    const p = [[x2, y2], [x2 - ux * 8 - uy * 4, y2 - uy * 8 + ux * 4], [x2 - ux * 8 + uy * 4, y2 - uy * 8 - ux * 4]];
    this.add(`<polygon points="${p.map((q) => q.map((v) => v.toFixed(1)).join(',')).join(' ')}" class="fill-${cls}"/>`);
    const bx = x1 + (x2 - x1) * badgeAt, by = y1 + (y2 - y1) * badgeAt;
    this.add(`<circle cx="${bx}" cy="${by}" r="8" class="fill-${cls}"/>`);
    this.text(String(n), bx, by, { size: 9, cls: 'badge', bold: true });
  }
  /** An angle input: an arc from one direction to another (degrees, SVG's clockwise) with its number. */
  angle(n, cx, cy, r, from, to) {
    const cls = this.beamClass(n), pt = (deg, k = r) => [cx + k * Math.cos(deg * RAD), cy + k * Math.sin(deg * RAD)].map((v) => v.toFixed(1));
    const [ax, ay] = pt(from), [bx, by] = pt(to), [tx, ty] = pt((from + to) / 2);
    this.add(`<path d="M${ax} ${ay} A${r} ${r} 0 0 ${to > from ? 1 : 0} ${bx} ${by}" class="ray ${cls}" stroke-width="2"/><circle cx="${tx}" cy="${ty}" r="8" class="fill-${cls}"/>`);
    this.text(String(n), tx, ty, { size: 9, cls: 'badge', bold: true });
  }
  bracket(x1, y1, x2, y2, label, dx = 0, dy = -9) {
    const L = Math.hypot(x2 - x1, y2 - y1), nx = (-(y2 - y1) / L) * 4, ny = ((x2 - x1) / L) * 4;
    this.line(x1, y1, x2, y2, 'res', 1.4);
    this.line(x1 - nx, y1 - ny, x1 + nx, y1 + ny, 'res', 1.4);
    this.line(x2 - nx, y2 - ny, x2 + nx, y2 + ny, 'res', 1.4);
    this.text(label, (x1 + x2) / 2 + dx, (y1 + y2) / 2 + dy, { cls: 'res-t', bold: true });
  }
  text(t, x, y, { size = 10, cls = 'lbl', bold = false, left = false } = {}) {
    this.add(`<text x="${x}" y="${y}" font-size="${size}" class="${cls}"${bold ? ' font-weight="700"' : ''} text-anchor="${left ? 'start' : 'middle'}" dominant-baseline="central">${esc(t)}</text>`);
  }
  toString(title) {
    return `<svg viewBox="0 0 300 170" role="img" aria-label="${esc(title)}" class="diagram">${this.parts.join('')}</svg>`;
  }
}

export function diagramSvg(tool, next) {
  const d = new Svg(next);
  switch (tool.id) {
    case 'DISTANCE':
      d.floor(155); d.box(14, 25, 10, 130); d.box(276, 25, 10, 130);
      d.shot(1, 24, 100, 276, 100); d.bracket(24, 135, 276, 135, 'Distance');
      d.text('Back of the measure on the wall', 30, 82, { size: 9, left: true });
      break;
    case 'SUM': {
      d.floor(150);
      const xs = [20, 105, 170, 280];
      for (let i = 0; i < 3; i++) d.box(xs[i], 75, xs[i + 1] - xs[i], 75);
      for (let i = 0; i < 3; i++) d.shot(i + 1, xs[i], 62, xs[i + 1], 62);
      d.bracket(20, 32, 280, 32, 'Total'); d.text('One shot per piece', 150, 112, { size: 9 });
      break;
    }
    case 'SUBTRACT':
      d.floor(155); d.box(10, 20, 10, 135); d.box(280, 20, 10, 135); d.box(190, 95, 30, 60);
      d.text('cabinet', 205, 125, { size: 8 });
      d.shot(1, 20, 70, 280, 70, { badgeAt: 0.35 });
      d.shot(2, 20, 120, 190, 120, { drawMeter: false, badgeAt: 0.55 }); d.meter(20, 120, 0);
      d.bracket(190, 40, 280, 40, 'Difference'); d.text('Same spot for both', 25, 140, { size: 9, left: true });
      break;
    case 'AREA':
      d.box(40, 15, 220, 140);
      d.shot(1, 40, 70, 260, 70, { badgeAt: 0.6 }); d.shot(2, 170, 155, 170, 15, { badgeAt: 0.3 });
      d.text('Seen from above', 45, 145, { size: 8, left: true }); d.text('Length', 100, 60, { size: 9 }); d.text('Width', 190, 40, { size: 9, left: true });
      break;
    case 'VOLUME': {
      const dx = 60, dy = -38;
      d.line(50, 60, 50 + dx, 60 + dy); d.line(200, 60, 200 + dx, 60 + dy); d.line(200, 160, 200 + dx, 160 + dy);
      d.line(50 + dx, 60 + dy, 200 + dx, 60 + dy); d.line(200 + dx, 60 + dy, 200 + dx, 160 + dy);
      d.box(50, 60, 150, 100);
      d.shot(1, 52, 150, 198, 150, { badgeAt: 0.55 }); d.shot(2, 204, 152, 257, 118, { badgeAt: 0.55 }); d.shot(3, 62, 158, 62, 62, { badgeAt: 0.45 });
      d.text('Length', 125, 138, { size: 9 }); d.text('Width', 238, 150, { size: 9 }); d.text('Height', 70, 95, { size: 9, left: true });
      break;
    }
    case 'WALLS': {
      d.floor(150);
      const xs = [15, 110, 175, 255];
      for (let i = 0; i < 3; i++) d.box(xs[i], 45, xs[i + 1] - xs[i], 105);
      for (let i = 0; i < 3; i++) d.shot(i + 1, xs[i], 135, xs[i + 1], 135, { badgeAt: 0.6 });
      d.shot(4, 270, 150, 270, 45); d.text('Each wall', 135, 30, { size: 9 }); d.text('Height last', 270, 30, { size: 9 });
      break;
    }
    case 'TRIANGLE':
      d.add('<polygon points="40,150 260,150 175,30" class="box"/>');
      d.shot(1, 48, 144, 248, 144); d.shot(2, 250, 140, 177, 44); d.shot(3, 171, 44, 52, 138);
      d.text('A', 150, 162, { size: 9 }); d.text('B', 230, 85, { size: 9 }); d.text('C', 95, 85, { size: 9 });
      break;
    case 'HEIGHT_2PT':
      d.floor(158); d.box(240, 20, 14, 138);
      d.shot(2, 40, 152, 240, 22, { badgeAt: 0.55 }); d.shot(1, 40, 152, 240, 152, { badgeAt: 0.55 });
      d.bracket(270, 20, 270, 152, 'Height', 0, -78); d.text('Same spot for both shots', 40, 30, { size: 9, left: true });
      break;
    case 'HEIGHT_3PT':
      d.floor(160);
      d.line(44, 112, 28, 160, 'st', 1.6); d.line(44, 112, 60, 160, 'st', 1.6); d.line(44, 112, 44, 160, 'st', 1.6);
      d.box(240, 18, 14, 112); d.text('truss', 247, 140, { size: 8 });
      d.shot(1, 44, 106, 240, 20); d.shot(2, 44, 106, 240, 106, { drawMeter: false, badgeAt: 0.6 }); d.shot(3, 44, 106, 240, 128, { drawMeter: false, badgeAt: 0.8 });
      d.meter(44, 106, 0); d.bracket(272, 18, 272, 130, 'Height', 0, -68);
      d.text("Tripod: don't move it between shots", 20, 20, { size: 9, left: true });
      break;
    case 'CIRCLE':
      d.add('<circle cx="150" cy="88" r="62" class="box"/><circle cx="150" cy="88" r="2" class="fill-st"/>');
      d.shot(1, 88, 88, 212, 88, { badgeAt: 0.7 }); d.text('Through the center', 150, 162, { size: 9 });
      break;
    case 'CYLINDER':
      d.add('<path d="M95 40 V135 A55 14 0 0 0 205 135 V40" class="box"/><ellipse cx="150" cy="40" rx="55" ry="14" class="box"/>');
      d.shot(1, 95, 40, 205, 40, { badgeAt: 0.6 }); d.shot(2, 225, 146, 225, 40);
      d.text('Diameter', 150, 16, { size: 9 }); d.text('Height', 240, 78, { size: 9, left: true });
      break;
    case 'TRIANGLE_BH':
      d.add('<polygon points="40,145 260,145 170,28" class="box"/>');
      d.shot(1, 40, 145, 260, 145, { badgeAt: 0.3 }); d.shot(2, 170, 143, 170, 30, { badgeAt: 0.55 });
      d.text('Base', 106, 160, { size: 9 }); d.text('Height', 184, 105, { size: 9, left: true });
      break;
    case 'TRAPEZOID':
      d.add('<polygon points="35,145 265,145 215,35 95,35" class="box"/>');
      d.shot(1, 35, 145, 265, 145, { badgeAt: 0.25 }); d.shot(2, 95, 35, 215, 35); d.shot(3, 180, 143, 180, 37, { badgeAt: 0.55 });
      d.text('Bottom', 92, 161, { size: 9 }); d.text('Top', 155, 18, { size: 9 }); d.text('Height', 194, 100, { size: 9, left: true });
      break;
    case 'DIAGONAL':
      d.box(60, 25, 180, 115);
      d.shot(1, 60, 140, 240, 140, { badgeAt: 0.7 }); d.shot(2, 60, 138, 60, 25, { badgeAt: 0.6 });
      d.line(62, 138, 238, 27, 'res', 1.6); d.line(62, 27, 238, 138, 'res', 1.6);
      d.text('Both diagonals', 150, 58, { cls: 'res-t', bold: true }); d.text('Width', 200, 157, { size: 9 }); d.text('Depth', 28, 70, { size: 9 });
      break;
    case 'SLOPE':
      d.floor(150); d.add('<polygon points="30,150 240,150 240,70" class="box"/>');
      d.shot(1, 256, 150, 256, 70); d.shot(2, 30, 142, 238, 142, { badgeAt: 0.65 });
      d.text('Angle', 88, 112, { cls: 'res-t', bold: true }); d.text('Rise', 280, 110, { size: 9 }); d.text('Run', 130, 130, { size: 9 });
      break;
    case 'HEIGHT_ANGLE':
      d.floor(158); d.box(240, 20, 14, 138);
      d.line(40, 152, 238, 152, 'st', 1);
      d.shot(1, 40, 152, 240, 22, { badgeAt: 0.55 }); d.angle(2, 40, 152, 74, 0, -33);
      d.bracket(270, 20, 270, 152, 'Height', 0, -78);
      break;
    case 'TWO_POINTS':
      d.box(236, 12, 14, 146); d.line(34, 100, 234, 100, 'st', 1);
      d.shot(1, 34, 100, 236, 25, { badgeAt: 0.68 }); d.shot(3, 34, 100, 236, 145, { drawMeter: false, badgeAt: 0.68 });
      d.angle(2, 34, 100, 84, 0, -20.4); d.angle(4, 34, 100, 112, 0, 12.6);
      d.bracket(268, 28, 268, 145, 'Between', 4, -72);
      d.text('Same spot for both shots', 20, 160, { size: 9, left: true });
      break;
  }
  return d.toString(`${tool.title} diagram`);
}
