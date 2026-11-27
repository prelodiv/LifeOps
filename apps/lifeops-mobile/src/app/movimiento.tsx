import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { addTransaction, getOpenDebts } from '@/db/repo';
import type { Debt, TransactionKind } from '@/db/types';
import { formatCop, parseCopInput } from '@/domain/money';
import { Btn, Chip, Field, Screen } from '@/ui/components';
import { C, T } from '@/ui/theme';

const KINDS: { value: TransactionKind; label: string }[] = [
  { value: 'expense', label: 'Gasto' },
  { value: 'income', label: 'Ingreso' },
  { value: 'debt_payment', label: 'Pago a deuda' },
  { value: 'card_purchase', label: 'Compra con tarjeta' },
];

// Comida y salidas van separadas a propósito: son lo que se quiere recortar.
const EXPENSE_CATEGORIES = ['comida', 'salidas', 'gasolina', 'mercado', 'servicios', 'suscripciones', 'salud', 'moto', 'otros'];
const INCOME_CATEGORIES = ['quincena', 'prima', 'regalo', 'otros'];

export default function MovimientoScreen() {
  const params = useLocalSearchParams<{
    kind?: TransactionKind;
    amount?: string;
    description?: string;
    debtId?: string;
    notificationId?: string;
  }>();
  const db = useSQLiteContext();

  const [kind, setKind] = useState<TransactionKind>(params.kind ?? 'expense');
  const [amount, setAmount] = useState(params.amount ?? '');
  const [description, setDescription] = useState(params.description ?? '');
  const [category, setCategory] = useState<string | null>(null);
  const [debtId, setDebtId] = useState<number | null>(params.debtId ? Number(params.debtId) : null);
  const [fromAccount, setFromAccount] = useState(true);
  const [debts, setDebts] = useState<Debt[]>([]);

  useEffect(() => {
    void getOpenDebts(db).then(setDebts);
  }, [db]);

  const needsDebt = kind === 'debt_payment' || kind === 'card_purchase';
  const debtOptions = kind === 'card_purchase' ? debts.filter((d) => d.kind === 'credit_card' || d.kind === 'revolving') : debts;
  const categories = kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const parsed = parseCopInput(amount);

  const save = async () => {
    if (!parsed) return Alert.alert('Monto inválido', 'Escribe el monto en pesos.');
    if (needsDebt && debtId == null) return Alert.alert('Elige la deuda', kind === 'card_purchase' ? '¿Con qué tarjeta?' : '¿A cuál deuda?');
    try {
      await addTransaction(db, {
        kind,
        amount: parsed,
        debtId: needsDebt ? debtId : null,
        affectsAccount: kind === 'debt_payment' ? fromAccount : false,
        description: description.trim() || null,
        category: kind === 'debt_payment' ? 'deudas' : category,
        source: params.notificationId ? 'notification' : 'manual',
        notificationId: params.notificationId ? Number(params.notificationId) : null,
      });
      router.back();
    } catch (e) {
      Alert.alert('No se pudo guardar', e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Screen>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {KINDS.map((k) => (
          <Chip key={k.value} label={k.label} selected={kind === k.value} onPress={() => setKind(k.value)} />
        ))}
      </View>

      <Field
        label="Monto"
        value={amount}
        onChangeText={setAmount}
        keyboardType="number-pad"
        placeholder="45000"
        autoFocus={!params.amount}
      />
      <Text style={[T.hero, { color: kind === 'income' ? C.cyan : kind === 'debt_payment' ? C.acid : C.hot }]}>
        {formatCop(parsed ?? 0)}
      </Text>

      <Field label="Descripción" value={description} onChangeText={setDescription} placeholder="Almuerzo, gasolina, ..." />

      {needsDebt ? (
        <View style={{ gap: 6 }}>
          <Text style={T.label}>{kind === 'card_purchase' ? 'Tarjeta' : 'Deuda'}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {debtOptions.map((d) => (
              <Chip key={d.id} label={d.name} selected={debtId === d.id} onPress={() => setDebtId(d.id)} color={C.hot} />
            ))}
          </View>
        </View>
      ) : (
        <View style={{ gap: 6 }}>
          <Text style={T.label}>Categoría</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {categories.map((c) => (
              <Chip key={c} label={c} selected={category === c} onPress={() => setCategory(category === c ? null : c)} />
            ))}
          </View>
        </View>
      )}

      {kind === 'debt_payment' ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip label="Desde Bancolombia" selected={fromAccount} onPress={() => setFromAccount(true)} />
          <Chip label="Otra fuente" selected={!fromAccount} onPress={() => setFromAccount(false)} />
        </View>
      ) : null}

      <Text style={[T.small, { fontSize: 12 }]}>
        {kind === 'expense' && 'Sale de Bancolombia.'}
        {kind === 'income' && 'Entra a Bancolombia.'}
        {kind === 'debt_payment' && (fromAccount ? 'Baja la deuda y sale de Bancolombia.' : 'Baja la deuda; Bancolombia no cambia.')}
        {kind === 'card_purchase' && 'Sube la deuda de la tarjeta; Bancolombia no cambia hasta que la pagues.'}
      </Text>

      <Btn label="Guardar" onPress={save} />
    </Screen>
  );
}
