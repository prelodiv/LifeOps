import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { getOpenDebts, getPendingNotifications, ignoreNotification, ingestNotifications } from '@/db/repo';
import { formatCop } from '@/domain/money';
import { Btn, Empty, Panel, Screen, SectionLabel, SlashHeader, Tag } from '@/ui/components';
import { C, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

import * as Listener from '../../../modules/notification-listener';

async function loadInbox(db: SQLiteDatabase) {
  const [pending, debts] = await Promise.all([getPendingNotifications(db), getOpenDebts(db)]);
  return { pending, debts, permission: Listener.hasPermission() };
}

const SOURCE_LABEL: Record<string, string> = {
  bancolombia: 'Bancolombia',
  rappi: 'Rappi',
  falabella: 'Falabella',
  nequi: 'Nequi',
  other: 'Otra app',
};

export default function ConfirmarScreen() {
  const { data, reload, db } = useLoader(loadInbox);
  const [syncing, setSyncing] = useState(false);

  const syncNow = async () => {
    setSyncing(true);
    try {
      const items = await Listener.drain();
      if (items.length) await ingestNotifications(db, items);
      await reload();
    } finally {
      setSyncing(false);
    }
  };

  const findCard = (source: string | null) =>
    data?.debts.find((d) => d.name.toLowerCase().includes(source ?? '___') || d.creditor.toLowerCase().includes(source ?? '___'));

  return (
    <Screen>
      <SlashHeader kicker="Cartera · leídos de tus notificaciones" title="Por confirmar" menu />

      {!Listener.isAvailable ? (
        <Panel accent={C.amber}>
          <Text style={T.body}>El lector de notificaciones solo funciona en la app instalada en Android.</Text>
        </Panel>
      ) : data && !data.permission ? (
        <Panel accent={C.hot}>
          <Text style={[T.h2, { marginBottom: 6 }]}>Activa el lector</Text>
          <Text style={[T.small, { marginBottom: 12 }]}>
            Dale a LiveOps &quot;Acceso a notificaciones&quot;. Solo se guardan las que traen un monto en pesos, y todo se queda
            en tu teléfono.
          </Text>
          <Btn label="Abrir ajustes" onPress={() => Listener.openPermissionSettings()} />
        </Panel>
      ) : data ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons name="radio" size={16} color={C.acid} />
          <Text style={[T.small, { flex: 1 }]}>Lector activo. Lo que pagues aparece aquí.</Text>
          <Btn label={syncing ? '...' : 'Revisar'} variant="ghost" onPress={syncNow} />
        </View>
      ) : null}

      <SectionLabel>{`Pendientes (${data?.pending.length ?? 0})`}</SectionLabel>

      {data && data.pending.length === 0 ? (
        <Empty title="Todo al día" body="Cuando Bancolombia, Rappi o Falabella te notifiquen un movimiento, lo verás aquí." />
      ) : null}

      {data?.pending.map((n) => {
        const card = findCard(n.parsed_source);
        const amount = n.parsed_amount;
        const go = (kind: string, extra: Record<string, string> = {}) =>
          router.push({
            pathname: '/movimiento',
            params: {
              kind,
              amount: amount ? String(amount) : '',
              description: n.parsed_merchant ?? n.title ?? '',
              notificationId: String(n.id),
              ...extra,
            },
          });

        return (
          <Panel key={n.id} accent={n.parsed_kind === 'income' ? C.cyan : C.amber}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <Tag label={SOURCE_LABEL[n.parsed_source ?? 'other'] ?? 'Otra app'} color={C.dim} />
              <Text style={[T.small, { fontSize: 11 }]}>{n.posted_at.slice(5, 16)}</Text>
            </View>
            <Text style={[T.num, { fontSize: 26, color: n.parsed_kind === 'income' ? C.cyan : C.text }]}>
              {amount != null ? formatCop(amount) : 'Monto no detectado'}
            </Text>
            <Text style={[T.small, { marginTop: 4 }]} numberOfLines={4}>
              {n.title ? `${n.title} — ` : ''}
              {n.text}
            </Text>
            <Text style={[T.small, { fontSize: 10, color: C.faint, marginTop: 2 }]}>{n.package_name}</Text>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
              {n.parsed_kind === 'income' ? (
                <Btn label="Ingreso" onPress={() => go('income')} />
              ) : card ? (
                <Btn label={`Compra ${card.name}`} onPress={() => go('card_purchase', { debtId: String(card.id) })} />
              ) : (
                <Btn label="Gasto" onPress={() => go('expense')} />
              )}
              <Btn label="Otro" variant="ghost" onPress={() => go(n.parsed_kind === 'income' ? 'income' : 'expense')} />
              <Btn
                label="Ignorar"
                variant="ghost"
                onPress={async () => {
                  await ignoreNotification(db, n.id);
                  await reload();
                }}
              />
            </View>
          </Panel>
        );
      })}
    </Screen>
  );
}
