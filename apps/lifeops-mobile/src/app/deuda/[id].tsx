import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import { addTransaction, deleteTransaction, getDebt, getDebtTransactions } from '@/db/repo';
import { KIND_LABEL, PAYER_LABEL } from '@/db/types';
import { formatCop, parseCopInput } from '@/domain/money';
import { Btn, Chip, Field, HpBar, Panel, Screen, SectionLabel, Stat, Tag } from '@/ui/components';
import { C, SIZE_COLOR, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

const TX_LABEL: Record<string, string> = {
  debt_payment: 'Pago',
  card_purchase: 'Compra',
  expense: 'Gasto',
  income: 'Ingreso',
};

export default function DebtDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const debtId = Number(id);

  const { data, reload, db } = useLoader(
    async (database: SQLiteDatabase) => {
      const [debt, history] = await Promise.all([getDebt(database, debtId), getDebtTransactions(database, debtId)]);
      return { debt, history };
    },
    [debtId],
  );

  // null = el usuario no ha escrito nada: se muestra la cuota sugerida.
  const [typed, setTyped] = useState<string | null>(null);
  const [fromAccount, setFromAccount] = useState(true);
  const [busy, setBusy] = useState(false);
  const [hit, setHit] = useState<number | null>(null);

  const debt = data?.debt;
  const suggested = debt ? (debt.kind === 'revolving' ? debt.balance : Math.min(debt.installment ?? 0, debt.balance)) : 0;

  const amountText = typed ?? (suggested > 0 ? String(suggested) : '');

  if (!data) return <Screen>{null}</Screen>;
  if (!debt) {
    return (
      <Screen>
        <Text style={T.body}>Esta deuda ya no existe.</Text>
      </Screen>
    );
  }

  const color = debt.closed_at ? C.acid : SIZE_COLOR(debt.balance);
  const max = Math.max(debt.original_amount, debt.balance);
  const isCard = debt.kind === 'credit_card' || debt.kind === 'revolving';

  const pay = async () => {
    const amount = parseCopInput(amountText);
    if (!amount) return Alert.alert('Monto inválido', 'Escribe cuánto pagaste.');
    if (amount > debt.balance) {
      const ok = await new Promise<boolean>((resolve) =>
        Alert.alert('¿Seguro?', `Pagas ${formatCop(amount)} y la deuda es ${formatCop(debt.balance)}.`, [
          { text: 'Cancelar', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Sí, registrar', onPress: () => resolve(true) },
        ]),
      );
      if (!ok) return;
    }
    setBusy(true);
    try {
      await addTransaction(db, {
        kind: 'debt_payment',
        amount,
        debtId: debt.id,
        affectsAccount: fromAccount,
        description: `Pago ${debt.name}`,
        category: 'deudas',
      });
      setHit(amount);
      setTyped(null);
      await reload();
      setTimeout(() => setHit(null), 2200);
    } catch (e) {
      Alert.alert('No se pudo registrar', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const removeTx = (txId: number, label: string) =>
    Alert.alert('Deshacer movimiento', `¿Borrar "${label}"? El saldo vuelve a como estaba.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          await deleteTransaction(db, txId);
          await reload();
        },
      },
    ]);

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: '',
          headerRight: () => (
            <Pressable onPress={() => router.push({ pathname: '/deuda/editar', params: { id: String(debt.id) } })} hitSlop={12}>
              <Ionicons name="create-outline" size={22} color={C.text} />
            </Pressable>
          ),
        }}
      />

      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          {debt.closed_at ? <Tag label="Pagada" color={C.acid} /> : null}
          <Tag label={KIND_LABEL[debt.kind]} />
          {debt.payer !== 'me' ? <Tag label={`La paga: ${PAYER_LABEL[debt.payer] ?? debt.payer}`} color={C.cyan} /> : null}
        </View>
        <Text style={T.h1}>{debt.name}</Text>
        <Text style={T.small}>{debt.creditor}</Text>
      </View>

      <Panel accent={color}>
        <Text style={T.label}>Saldo pendiente</Text>
        <Text style={[T.hero, { color }]}>{formatCop(debt.balance)}</Text>
        <View style={{ marginVertical: 10 }}>
          <HpBar ratio={max > 0 ? debt.balance / max : 0} color={color} height={14} />
        </View>
        {hit ? <Text style={[T.h2, { color: C.acid }]}>−{formatCop(hit)} · pago registrado</Text> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 12, marginTop: 8 }}>
          <View style={{ width: '50%' }}>
            <Stat label="Inicial" value={formatCop(debt.original_amount)} color={C.dim} />
          </View>
          {debt.installment ? (
            <View style={{ width: '50%' }}>
              <Stat label="Cuota" value={formatCop(debt.installment)} />
            </View>
          ) : null}
          {debt.due_day ? (
            <View style={{ width: '50%' }}>
              <Stat label="Día de pago" value={String(debt.due_day)} color={C.amber} />
            </View>
          ) : null}
          {debt.installment && debt.balance > 0 ? (
            <View style={{ width: '50%' }}>
              <Stat label="Cuotas restantes" value={`~${Math.ceil(debt.balance / debt.installment)}`} color={C.dim} />
            </View>
          ) : null}
        </View>
        {debt.interest_note ? <Text style={[T.small, { marginTop: 10 }]}>Interés: {debt.interest_note}</Text> : null}
        {debt.notes ? <Text style={[T.small, { marginTop: 4 }]}>{debt.notes}</Text> : null}
      </Panel>

      {!debt.closed_at || isCard ? (
        <>
          <SectionLabel>Registrar pago</SectionLabel>
          <Panel accent={C.acid}>
            <View style={{ gap: 12 }}>
              <Field
                label="Monto del pago"
                value={amountText}
                onChangeText={setTyped}
                keyboardType="number-pad"
                placeholder="200000"
                hint={amountText ? formatCop(parseCopInput(amountText) ?? 0) : undefined}
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Chip label="Desde Bancolombia" selected={fromAccount} onPress={() => setFromAccount(true)} />
                <Chip label="Otra fuente" selected={!fromAccount} onPress={() => setFromAccount(false)} />
              </View>
              <Btn label={busy ? '...' : 'Registrar pago'} onPress={pay} />
              {isCard ? (
                <Btn
                  label="Registrar compra con esta tarjeta"
                  variant="ghost"
                  onPress={() =>
                    router.push({ pathname: '/movimiento', params: { kind: 'card_purchase', debtId: String(debt.id) } })
                  }
                />
              ) : null}
            </View>
          </Panel>
        </>
      ) : null}

      <SectionLabel>Historial</SectionLabel>
      <Panel>
        {data.history.length === 0 ? (
          <Text style={T.small}>Todavía no hay movimientos.</Text>
        ) : (
          data.history.map((t, i) => (
            <Pressable
              key={t.id}
              onLongPress={() => removeTx(t.id, `${TX_LABEL[t.kind]} ${formatCop(t.amount)}`)}
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                paddingVertical: 8,
                borderTopWidth: i === 0 ? 0 : 1,
                borderTopColor: C.line,
              }}>
              <View>
                <Text style={T.body}>{TX_LABEL[t.kind]}</Text>
                <Text style={[T.small, { fontSize: 12 }]}>
                  {t.occurred_at.slice(0, 16)}
                  {t.source === 'notification' ? ' · automático' : ''}
                </Text>
              </View>
              <Text style={[T.num, { color: t.kind === 'debt_payment' ? C.acid : C.hot }]}>
                {t.kind === 'debt_payment' ? '−' : '+'}
                {formatCop(t.amount)}
              </Text>
            </Pressable>
          ))
        )}
      </Panel>
      {data.history.length > 0 ? (
        <Text style={[T.small, { fontSize: 11, textAlign: 'center' }]}>Mantén presionado un movimiento para deshacerlo</Text>
      ) : null}
    </Screen>
  );
}
