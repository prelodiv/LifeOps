import Ionicons from '@expo/vector-icons/Ionicons';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import { getGaps } from '@/ai/memory';
import { getLabStats, getTraceDetail, type LabStats } from '@/ai/telemetry';
import { Chip, Empty, Panel, Screen, SectionLabel, SlashHeader, Stat } from '@/ui/components';
import { C, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

// Laboratorio de Saiky: lo que dicen las trazas. Sirve para decidir qué mejorar
// (prompt, herramientas, modelo) con datos y no a ojo.

const PERIODS = [
  { days: 7, label: '7 días' },
  { days: 30, label: '30 días' },
  { days: 0, label: 'Todo' },
];

const SIGNAL_UI: Record<string, { label: string; icon: 'repeat' | 'flame' | 'arrow-undo'; color: string }> = {
  repeticion: { label: 'Repetiste la pregunta', icon: 'repeat', color: C.amber },
  frustracion: { label: 'Te frustraste', icon: 'flame', color: C.magenta },
  correccion: { label: 'Corregiste lo que hizo', icon: 'arrow-undo', color: C.violet },
};

const GAP_REASON: Record<string, string> = {
  no_existe_aun: 'La app aún no lo tiene',
  falta_permiso: 'Falta un permiso',
  falta_configuracion: 'Falta una clave o cuenta',
  limite_android: 'Límite de Android',
  limite_de_otra_app: 'Límite de la otra app',
  otro: 'Otro',
};

const pct = (part: number, total: number) => (total > 0 ? `${Math.round((part / total) * 100)}%` : '—');
const usd = (n: number) => (n < 0.01 && n > 0 ? `US$${n.toFixed(4)}` : `US$${n.toFixed(2)}`);
const ms = (n: number | null) => (n == null ? '—' : n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`);

async function showTrace(db: SQLiteDatabase, id: number) {
  const d = await getTraceDetail(db, id);
  if (!d) return;
  const tools = d.tools.map((t) => `• ${t.tool} (${t.decision}${t.ok === 0 ? ', falló' : ''})`).join('\n') || '• ninguna';
  const models = d.models.map((m) => `• ${m.model}: ${m.tokens_in}+${m.tokens_out} tokens, ${m.latency_ms} ms${m.ok ? '' : ' ✗'}`).join('\n');
  Alert.alert(
    `Traza #${id}`,
    `Dijiste: ${d.trace.user_text ?? '—'}\n\nRespondió: ${String(d.trace.final_text ?? '—').slice(0, 400)}\n\nHerramientas:\n${tools}\n\nModelo:\n${models}`,
  );
}

function ToolRow({ t }: { t: LabStats['byTool'][number] }) {
  const errRate = t.uses ? t.errors / t.uses : 0;
  const rejRate = t.uses ? t.rejected / t.uses : 0;
  const flag = errRate > 0.2 || rejRate > 0.3;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 7, borderBottomWidth: 1, borderColor: C.line, gap: 8 }}>
      <View style={{ flex: 1 }}>
        <Text style={[T.body, { fontSize: 14, color: flag ? C.amber : C.text }]}>
          {t.tool} {t.writes ? <Text style={{ color: C.faint, fontSize: 11 }}>escribe</Text> : null}
        </Text>
        {flag ? <Text style={[T.small, { fontSize: 11, color: C.amber }]}>Revisar: {errRate > 0.2 ? 'falla seguido' : 'la rechazas seguido'}</Text> : null}
      </View>
      <Text style={[T.num, s.cell]}>{t.uses}</Text>
      <Text style={[T.num, s.cell, { color: t.errors ? C.magenta : C.dim }]}>{pct(t.errors, t.uses)}</Text>
      <Text style={[T.num, s.cell, { color: t.rejected ? C.amber : C.dim }]}>{pct(t.rejected, t.uses)}</Text>
      <Text style={[T.num, s.cell, { width: 58 }]}>{ms(t.avg_ms)}</Text>
    </View>
  );
}

export default function LaboratorioScreen() {
  const [days, setDays] = useState(7);
  const { data, db } = useLoader((database: SQLiteDatabase) => getLabStats(database, days), [days]);
  const { data: gaps } = useLoader((database: SQLiteDatabase) => getGaps(database), []);

  return (
    <Screen>
      <SlashHeader kicker="Saiky · observabilidad" title="Laboratorio" menu />

      <View style={{ flexDirection: 'row', gap: 8 }}>
        {PERIODS.map((p) => (
          <Chip key={p.days} label={p.label} selected={days === p.days} onPress={() => setDays(p.days)} color={C.hot} />
        ))}
      </View>

      {data && data.traces === 0 ? (
        <Empty title="Sin trazas todavía" body="Habla con Saiky, dicta o calcula una comida: cada interacción queda medida aquí." />
      ) : null}

      {data && data.traces > 0 ? (
        <>
          <Panel accent={C.acid}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
              <View style={{ width: '50%' }}>
                <Stat label="Interacciones" value={String(data.traces)} sub={data.byChannel.map((c) => `${c.n} ${c.channel}`).join(' · ')} />
              </View>
              <View style={{ width: '50%' }}>
                <Stat label="Costo" value={usd(data.costUsd)} color={C.acid} sub={`${data.modelCalls} llamadas al modelo`} />
              </View>
              <View style={{ width: '50%' }}>
                <Stat label="Latencia p50 / p95" value={`${ms(data.latencyP50)}`} sub={`p95: ${ms(data.latencyP95)}`} />
              </View>
              <View style={{ width: '50%' }}>
                <Stat
                  label="Fallaron"
                  value={pct(data.errors, data.traces)}
                  color={data.errors ? C.magenta : C.text}
                  sub={`${data.errors} errores · ${data.abandoned} abandonadas`}
                />
              </View>
              <View style={{ width: '50%' }}>
                <Stat label="Tokens" value={`${Math.round((data.tokensIn + data.tokensOut) / 1000)}k`} sub={`${data.tokensIn} entrada · ${data.tokensOut} salida`} />
              </View>
              <View style={{ width: '50%' }}>
                <Stat label="Pulgares" value={`${data.thumbsUp} 👍  ${data.thumbsDown} 👎`} />
              </View>
            </View>
          </Panel>

          <SectionLabel>Lo que te pidió y no pudo</SectionLabel>
          <Text style={[T.small, { fontSize: 12 }]}>Cada vez que le pides algo que no sabe hacer, lo anota con el porqué. Es la lista de lo que falta construir.</Text>
          <Panel>
            {gaps && gaps.length > 0 ? (
              gaps.map((g) => (
                <View key={g.id} style={{ paddingVertical: 6, borderBottomWidth: 1, borderColor: C.line }}>
                  <Text style={[T.body, { fontSize: 14 }]}>{g.request}</Text>
                  <Text style={[T.small, { fontSize: 11, color: C.amber }]}>
                    {GAP_REASON[g.reason] ?? g.reason} · {g.at.slice(0, 10)}
                    {g.detail ? ` · ${g.detail}` : ''}
                  </Text>
                </View>
              ))
            ) : (
              <Text style={[T.small, { fontSize: 12 }]}>Nada todavía.</Text>
            )}
          </Panel>

          <SectionLabel>Señales de que Saiky la embarró</SectionLabel>
          <Text style={[T.small, { fontSize: 12 }]}>Se detectan solas: repetir casi lo mismo, frases como &quot;no me entendiste&quot; o borrar lo que acababa de registrar.</Text>
          <View style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap' }}>
            {Object.entries(SIGNAL_UI).map(([k, ui]) => (
              <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name={ui.icon} size={16} color={ui.color} />
                <Text style={[T.body, { color: ui.color }]}>{data.signals.find((x) => x.signal === k)?.n ?? 0}</Text>
                <Text style={[T.small, { fontSize: 11 }]}>{ui.label.toLowerCase()}</Text>
              </View>
            ))}
          </View>
          {data.recentSignals.map((r) => {
            const ui = SIGNAL_UI[r.signal];
            return (
              <Pressable key={r.id} onPress={() => void showTrace(db as SQLiteDatabase, r.id)}>
                <View style={{ borderLeftWidth: 3, borderColor: ui?.color ?? C.line, paddingLeft: 10, paddingVertical: 4, gap: 2 }}>
                  <Text style={[T.label, { color: ui?.color, fontSize: 10 }]}>{ui?.label}</Text>
                  <Text style={[T.body, { fontSize: 14 }]} numberOfLines={2}>
                    Pediste: {r.user_text ?? '—'}
                  </Text>
                  <Text style={[T.small, { fontSize: 12 }]} numberOfLines={2}>
                    Respondió: {r.final_text ?? '—'}
                  </Text>
                  {r.signal_detail ? <Text style={[T.small, { fontSize: 11, color: C.faint }]}>Después: {r.signal_detail}</Text> : null}
                </View>
              </Pressable>
            );
          })}

          <SectionLabel>Herramientas</SectionLabel>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Text style={[T.label, { flex: 1, fontSize: 9 }]}>Método</Text>
            <Text style={[T.label, s.cell, { fontSize: 9 }]}>Usos</Text>
            <Text style={[T.label, s.cell, { fontSize: 9 }]}>Error</Text>
            <Text style={[T.label, s.cell, { fontSize: 9 }]}>Rechazo</Text>
            <Text style={[T.label, s.cell, { width: 58, fontSize: 9 }]}>Tiempo</Text>
          </View>
          {data.byTool.length === 0 ? <Text style={T.small}>Todavía no ha usado herramientas.</Text> : null}
          {data.byTool.map((t) => (
            <ToolRow key={t.tool} t={t} />
          ))}

          <SectionLabel>Modelos</SectionLabel>
          {data.byModel.map((m) => (
            <View key={m.model} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 }}>
              <Text style={[T.body, { fontSize: 14, flex: 1 }]}>{m.model}</Text>
              <Text style={[T.small, { color: C.text }]}>
                {m.calls} · {usd(m.cost)} · {ms(m.avg_ms)}
                {m.errors ? <Text style={{ color: C.magenta }}> · {m.errors} ✗</Text> : null}
              </Text>
            </View>
          ))}

          <SectionLabel>Costo por día (14 días)</SectionLabel>
          {(() => {
            const max = Math.max(...data.byDay.map((d) => d.cost), 0.0001);
            return data.byDay.map((d) => (
              <View key={d.day} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={[T.small, { width: 44, fontSize: 11 }]}>{d.day.slice(5)}</Text>
                <View style={{ flex: 1, height: 10, backgroundColor: C.panelHi }}>
                  <View style={{ width: `${(d.cost / max) * 100}%`, height: '100%', backgroundColor: C.acid }} />
                </View>
                <Text style={[T.small, { width: 92, fontSize: 11, textAlign: 'right' }]}>
                  {usd(d.cost)} · {d.traces}
                </Text>
              </View>
            ));
          })()}

          {data.recentErrors.length > 0 ? (
            <>
              <SectionLabel>Errores recientes</SectionLabel>
              {data.recentErrors.map((e, i) => (
                <View key={i} style={{ paddingVertical: 4 }}>
                  <Text style={[T.small, { fontSize: 11, color: C.faint }]}>
                    {e.at.slice(5, 16)} · {e.where}
                  </Text>
                  <Text style={[T.small, { color: C.magenta }]}>{e.error}</Text>
                </View>
              ))}
            </>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const s = { cell: { width: 44, textAlign: 'right' as const, fontSize: 13, color: C.text } };
