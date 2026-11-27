import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { createDebt, deleteDebt, getDebt, updateDebt, type NewDebt } from '@/db/repo';
import { KIND_LABEL, type DebtKind } from '@/db/types';
import { formatCop, parseCopInput } from '@/domain/money';
import { Btn, Chip, Field, Screen } from '@/ui/components';
import { C, T } from '@/ui/theme';

const KINDS: DebtKind[] = ['loan', 'installments', 'credit_card', 'revolving', 'personal'];
const PAYERS = [
  { value: 'me', label: 'Yo' },
  { value: 'father', label: 'Papá' },
  { value: 'stepfather', label: 'Padrastro' },
];

export default function EditDebtScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editingId = id ? Number(id) : null;
  const db = useSQLiteContext();

  const [name, setName] = useState('');
  const [creditor, setCreditor] = useState('');
  const [kind, setKind] = useState<DebtKind>('loan');
  const [original, setOriginal] = useState('');
  const [balance, setBalance] = useState('');
  const [installment, setInstallment] = useState('');
  const [dueDay, setDueDay] = useState('');
  const [interest, setInterest] = useState('');
  const [payer, setPayer] = useState('me');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (editingId == null) return;
    void getDebt(db, editingId).then((d) => {
      if (!d) return;
      setName(d.name);
      setCreditor(d.creditor);
      setKind(d.kind);
      setOriginal(String(d.original_amount));
      setBalance(String(d.balance));
      setInstallment(d.installment ? String(d.installment) : '');
      setDueDay(d.due_day ? String(d.due_day) : '');
      setInterest(d.interest_note ?? '');
      setPayer(d.payer);
      setNotes(d.notes ?? '');
    });
  }, [db, editingId]);

  const save = async () => {
    const balanceValue = parseCopInput(balance);
    const originalValue = parseCopInput(original) ?? balanceValue;
    const day = dueDay ? Number(dueDay) : null;

    if (!name.trim()) return Alert.alert('Falta el nombre', 'Ej: Beca Fondo EPM');
    if (balanceValue == null) return Alert.alert('Falta el saldo', '¿Cuánto debes hoy?');
    if (day != null && (!Number.isInteger(day) || day < 1 || day > 31)) return Alert.alert('Día inválido', 'Usa un día entre 1 y 31.');

    const data: NewDebt = {
      name: name.trim(),
      creditor: creditor.trim() || name.trim(),
      kind,
      originalAmount: originalValue ?? balanceValue,
      balance: balanceValue,
      installment: parseCopInput(installment),
      dueDay: day,
      interestNote: interest.trim() || null,
      payer,
      notes: notes.trim() || null,
    };

    try {
      if (editingId == null) {
        const newId = await createDebt(db, data);
        router.replace(`/deuda/${newId}`);
      } else {
        await updateDebt(db, editingId, data);
        router.back();
      }
    } catch (e) {
      Alert.alert('No se pudo guardar', e instanceof Error ? e.message : String(e));
    }
  };

  const remove = () =>
    Alert.alert('Borrar deuda', 'Se borra la deuda. Sus movimientos quedan en el historial general sin deuda asociada.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          if (editingId == null) return;
          await deleteDebt(db, editingId);
          router.dismissTo('/cartera/deudas');
        },
      },
    ]);

  const money = (text: string) => {
    const v = parseCopInput(text);
    return v != null ? formatCop(v) : undefined;
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: editingId ? 'Editar deuda' : 'Nueva deuda' }} />

      <Field label="Nombre" value={name} onChangeText={setName} placeholder="Beca Fondo EPM" />
      <Field label="Acreedor" value={creditor} onChangeText={setCreditor} placeholder="Fondo EPM" />

      <View style={{ gap: 6 }}>
        <Text style={T.label}>Tipo</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {KINDS.map((k) => (
            <Chip key={k} label={KIND_LABEL[k]} selected={kind === k} onPress={() => setKind(k)} />
          ))}
        </View>
      </View>

      <Field
        label="Saldo de hoy"
        value={balance}
        onChangeText={setBalance}
        keyboardType="number-pad"
        placeholder="20400000"
        hint={money(balance)}
      />
      <Field
        label="Monto inicial (opcional)"
        value={original}
        onChangeText={setOriginal}
        keyboardType="number-pad"
        placeholder="Si lo dejas vacío, usa el saldo"
        hint={money(original)}
      />
      <Field
        label="Cuota mensual"
        value={installment}
        onChangeText={setInstallment}
        keyboardType="number-pad"
        placeholder="405000"
        hint={money(installment)}
      />
      <Field label="Día de pago" value={dueDay} onChangeText={setDueDay} keyboardType="number-pad" placeholder="15" />
      <Field label="Interés" value={interest} onChangeText={setInterest} placeholder="Ej: 1,2% MV · o 'sin interés'" />

      <View style={{ gap: 6 }}>
        <Text style={T.label}>¿Quién la paga?</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {PAYERS.map((p) => (
            <Chip key={p.value} label={p.label} selected={payer === p.value} onPress={() => setPayer(p.value)} color={C.cyan} />
          ))}
        </View>
      </View>

      <Field label="Notas" value={notes} onChangeText={setNotes} placeholder="Primera cuota en diciembre" multiline />

      <Btn label={editingId ? 'Guardar cambios' : 'Crear deuda'} onPress={save} />
      {editingId ? <Btn label="Borrar deuda" variant="danger" onPress={remove} /> : null}
    </Screen>
  );
}
