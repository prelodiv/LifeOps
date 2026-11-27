import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Alert, Pressable, Text, View } from 'react-native';

import { deleteTransaction, getRecentTransactions } from '@/db/repo';
import type { Transaction } from '@/db/types';
import { formatCop } from '@/domain/money';
import { Empty, Panel, Screen, SectionLabel, SlashHeader } from '@/ui/components';
import { C, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

type Row = Transaction & { debt_name: string | null };

const KIND: Record<string, { label: string; sign: string; color: string; icon: React.ComponentProps<typeof Ionicons>['name'] }> = {
  expense: { label: 'Gasto', sign: '−', color: C.text, icon: 'arrow-up-outline' },
  income: { label: 'Ingreso', sign: '+', color: C.cyan, icon: 'arrow-down-outline' },
  debt_payment: { label: 'Pago', sign: '−', color: C.acid, icon: 'flame-outline' },
  card_purchase: { label: 'Tarjeta', sign: '+', color: C.magenta, icon: 'card-outline' },
};

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Agrupa por día: "2026-11-26" → movimientos de ese día. */
function groupByDay(rows: Row[]): [string, Row[]][] {
  const map = new Map<string, Row[]>();
  for (const r of rows) {
    const day = r.occurred_at.slice(0, 10);
    map.set(day, [...(map.get(day) ?? []), r]);
  }
  return [...map.entries()];
}

function dayLabel(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const today = new Date();
  const date = new Date(y, m - 1, d);
  const diff = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - date.getTime()) / 86_400_000);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Ayer';
  return `${d} de ${MONTHS[m - 1]}`;
}

export default function MovimientosScreen() {
  const { data, reload, db } = useLoader((database: SQLiteDatabase) => getRecentTransactions(database, 200));

  const remove = (r: Row) =>
    Alert.alert('Deshacer movimiento', `¿Borrar ${KIND[r.kind].label.toLowerCase()} de ${formatCop(r.amount)}? Los saldos vuelven a como estaban.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          await deleteTransaction(db, r.id);
          await reload();
        },
      },
    ]);

  return (
    <Screen>
      <SlashHeader
        kicker="Cartera · historial"
        title="Movimientos"
        menu
        right={
          <Pressable
            onPress={() => router.push({ pathname: '/movimiento', params: { kind: 'expense' } })}
            hitSlop={12}
            accessibilityLabel="Nuevo movimiento">
            <Ionicons name="add-circle" size={34} color={C.acid} />
          </Pressable>
        }
      />

      {data && data.length === 0 ? (
        <Empty title="Sin movimientos" body="Registra un gasto, un ingreso o un pago y aparecerá aquí." />
      ) : null}

      {data
        ? groupByDay(data).map(([day, rows]) => (
            <View key={day} style={{ gap: 8 }}>
              <SectionLabel>{dayLabel(day)}</SectionLabel>
              <Panel>
                {rows.map((r, i) => {
                  const k = KIND[r.kind];
                  return (
                    <Pressable
                      key={r.id}
                      onLongPress={() => remove(r)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 12,
                        paddingVertical: 9,
                        borderTopWidth: i === 0 ? 0 : 1,
                        borderTopColor: C.line,
                      }}>
                      <Ionicons name={k.icon} size={18} color={k.color} />
                      <View style={{ flex: 1 }}>
                        <Text style={T.body} numberOfLines={1}>
                          {r.description || r.debt_name || k.label}
                        </Text>
                        <Text style={[T.small, { fontSize: 12 }]}>
                          {k.label}
                          {r.category ? ` · ${r.category}` : ''}
                          {r.debt_name && r.description ? ` · ${r.debt_name}` : ''}
                          {r.source === 'notification' ? ' · automático' : ''}
                        </Text>
                      </View>
                      <Text style={[T.num, { color: k.color, fontSize: 16 }]}>
                        {k.sign}
                        {formatCop(r.amount)}
                      </Text>
                    </Pressable>
                  );
                })}
              </Panel>
            </View>
          ))
        : null}

      {data && data.length > 0 ? (
        <Text style={[T.small, { fontSize: 11, textAlign: 'center' }]}>Mantén presionado un movimiento para deshacerlo</Text>
      ) : null}
    </Screen>
  );
}
