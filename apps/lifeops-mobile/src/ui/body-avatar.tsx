// Avatar del cuerpo: una silueta que cambia con el peso, la grasa y el músculo reales.
// Sin SVG ni imágenes: piezas de View con radios. Se dibuja dos veces, primero un poco más grande
// en el color de acento (contorno brillante) y encima el relleno, así las piezas se funden en una sola silueta.

import { Text, View, type ViewStyle } from 'react-native';

import { C } from './theme';

export interface BodyShape {
  weightKg: number;
  fatPct: number | null;
  muscleKg: number | null;
}

const HEIGHT_M = 1.82;
const clamp = (n: number) => Math.max(0, Math.min(1, n));

/** Factores 0–1: g = volumen general (IMC), f = grasa, mu = músculo relativo al peso. */
export function shapeFactors(b: BodyShape) {
  const bmi = b.weightKg / (HEIGHT_M * HEIGHT_M);
  const g = clamp((bmi - 19) / (36 - 19));
  const f = b.fatPct != null ? clamp((b.fatPct - 10) / (35 - 10)) : g;
  const mu = b.muscleKg ? clamp((b.muscleKg / b.weightKg - 0.33) / (0.47 - 0.33)) : 0.5;
  return { bmi, g, f, mu };
}

type Piece = { left: number; top: number; width: number; height: number; radius: ViewStyle['borderRadius']; rotate?: string; style?: ViewStyle };

function pieces(b: BodyShape): Piece[] {
  const { g, f, mu } = shapeFactors(b);
  const cx = 75;
  const head = 34;
  const neckW = 14 + 6 * g + 4 * mu;
  const shoulders = 72 + 24 * mu + 12 * g;
  const torso = 50 + 30 * g;
  const belly = torso + 24 * f;
  const arm = 12 + 9 * mu + 6 * f;
  const leg = 21 + 11 * g;
  const legGap = 4 + 6 * g;
  const hips = torso + 8 * f;
  return [
    { left: cx - head / 2, top: 0, width: head, height: head + 2, radius: head / 2 },
    { left: cx - neckW / 2, top: 28, width: neckW, height: 16, radius: 4 },
    { left: cx - shoulders / 2, top: 40, width: shoulders, height: 26, radius: 13 },
    { left: cx - shoulders / 2 + 2, top: 46, width: arm, height: 90, radius: arm / 2, rotate: `${8 + 6 * f}deg` },
    { left: cx + shoulders / 2 - arm - 2, top: 46, width: arm, height: 90, radius: arm / 2, rotate: `${-8 - 6 * f}deg` },
    { left: cx - torso / 2, top: 50, width: torso, height: 84, radius: 12 },
    {
      left: cx - belly / 2,
      top: 78 - 4 * f,
      width: belly,
      height: 50 + 12 * f,
      radius: 999,
    },
    { left: cx - hips / 2, top: 118, width: hips, height: 26, radius: 10 },
    { left: cx - legGap / 2 - leg, top: 132, width: leg, height: 108, radius: leg / 2.4 },
    { left: cx + legGap / 2, top: 132, width: leg, height: 108, radius: leg / 2.4 },
  ];
}

function Layer({ list, color, grow }: { list: Piece[]; color: string; grow: number }) {
  return (
    <>
      {list.map((p, i) => (
        <View
          key={i}
          style={{
            position: 'absolute',
            left: p.left - grow,
            top: p.top - grow,
            width: p.width + grow * 2,
            height: p.height + grow * 2,
            borderRadius: typeof p.radius === 'number' ? p.radius + grow : p.radius,
            backgroundColor: color,
            transform: p.rotate ? [{ rotate: p.rotate }] : undefined,
          }}
        />
      ))}
    </>
  );
}

export function BodyAvatar({
  shape,
  color = C.acid,
  fill = C.hotDeep,
  scale = 1,
  label,
  sub,
  dim,
}: {
  shape: BodyShape;
  color?: string;
  fill?: string;
  scale?: number;
  label?: string;
  sub?: string;
  dim?: boolean;
}) {
  const list = pieces(shape);
  return (
    <View style={{ alignItems: 'center', opacity: dim ? 0.55 : 1 }}>
      <View style={{ width: 150 * scale, height: 245 * scale }}>
        <View style={{ width: 150, height: 245, transform: [{ scale }], transformOrigin: 'top left' }}>
          <Layer list={list} color={color} grow={2} />
          <Layer list={list} color={fill} grow={0} />
        </View>
      </View>
      {label ? <Text style={{ color: dim ? C.dim : color, fontWeight: '900', fontSize: 13, marginTop: 6 }}>{label}</Text> : null}
      {sub ? <Text style={{ color: C.faint, fontSize: 10, fontWeight: '700' }}>{sub}</Text> : null}
    </View>
  );
}

/** Cómo se vería en la meta: baja grasa y conserva el músculo. */
export function goalShape(now: BodyShape, targetKg: number): BodyShape {
  const fatKg = now.fatPct != null ? (now.weightKg * now.fatPct) / 100 : null;
  const lost = now.weightKg - targetKg;
  const goalFatPct = fatKg != null ? Math.max(8, ((fatKg - lost) / targetKg) * 100) : null;
  return { weightKg: targetKg, fatPct: goalFatPct, muscleKg: now.muscleKg };
}
