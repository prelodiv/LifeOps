import * as Speech from 'expo-speech';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { addSpend, getMode, getSpentUsd, MODES, type AiMode } from '@/ai/models';
import { DEFAULT_BUDGET_USD, getApiKey, setApiKey, testConnection } from '@/ai/openai';
import { backupDb } from '@/db/backup';
import { getBudgets, getKcalGoal, getMainAccount, getRecurring, getSetting, setAccountBalance, setSetting } from '@/db/repo';
import type { Account, Recurring } from '@/db/types';
import { formatCop, formatMoney, parseCopInput, toCop } from '@/domain/money';
import { Btn, Chip, Field, HpBar, Panel, Screen, SectionLabel } from '@/ui/components';
import { C, T } from '@/ui/theme';
import {
  downloadWakeModel,
  openOverlaySettings,
  requestPinWidget,
  requestSaikyTile,
  startWake,
  stopWake,
  wakeStatus,
  type WakePhrase,
} from '../../modules/notification-listener';

export default function AjustesScreen() {
  const db = useSQLiteContext();
  const [account, setAccount] = useState<Account | null>(null);
  const [autonomy, setAutonomy] = useState(true);
  useEffect(() => {
    void getSetting(db, 'saiky_autonomia', '1').then((v) => setAutonomy(v === '1'));
  }, [db]);
  // Voces en español que trae el motor de voz del teléfono.
  const [voices, setVoices] = useState<Speech.Voice[]>([]);
  const [voice, setVoice] = useState('');
  useEffect(() => {
    void getSetting(db, 'saiky_voz', '').then(setVoice);
    void Speech.getAvailableVoicesAsync().then((all) =>
      setVoices(all.filter((v) => v.language.toLowerCase().startsWith('es')).sort((x, y) => x.language.localeCompare(y.language))),
    );
  }, [db]);
  const pickVoice = async (id: string) => {
    setVoice(id);
    await setSetting(db, 'saiky_voz', id);
    Speech.stop();
    Speech.speak('Hola, soy Saiky. Así sueno ahora.', id ? { voice: id } : { language: 'es-US' });
  };
  // "Hola Saiky" con Vosk: escucha dentro del celular.
  const [wakeOn, setWakeOn] = useState(() => wakeStatus().escuchando);
  const [wakeBusy, setWakeBusy] = useState('');
  const [phrase, setPhrase] = useState<WakePhrase>('hola_asistente');
  useEffect(() => {
    void getSetting(db, 'saiky_frase', 'hola_asistente').then((v) => setPhrase(v as WakePhrase));
  }, [db]);
  const pickPhrase = async (p: WakePhrase) => {
    setPhrase(p);
    await setSetting(db, 'saiky_frase', p);
    if (wakeStatus().escuchando) startWake(p); // reinicia con la frase nueva
  };
  const setWake = async (on: boolean) => {
    if (!on) {
      stopWake();
      setWakeOn(false);
      await setSetting(db, 'saiky_escucha', '0');
      return;
    }
    let st = wakeStatus();
    if (!st.modelo) {
      setWakeBusy('Descargando el oído de Saiky (~40 MB, una sola vez)…');
      const r = await downloadWakeModel();
      setWakeBusy('');
      if (r !== 'listo') return Alert.alert('No se pudo descargar', `${r}. Revisa el internet y vuelve a intentar.`);
      st = wakeStatus();
    }
    const r = startWake(phrase);
    if (r !== 'ok') return Alert.alert('No arrancó', r);
    setWakeOn(true);
    await setSetting(db, 'saiky_escucha', '1');
    if (!st.sobreApps) {
      Alert.alert(
        'Un permiso más',
        'Para que Saiky se abra sola cuando digas «Hola Saiky» con la pantalla en otra app, activa «Mostrar sobre otras apps» para LiveOps. Sin eso, te llega una notificación para tocar.',
        [{ text: 'Después' }, { text: 'Abrir', onPress: () => openOverlaySettings() }],
      );
    }
  };
  const setAutonomyValue = async (on: boolean) => {
    setAutonomy(on);
    await setSetting(db, 'saiky_autonomia', on ? '1' : '0');
  };
  const [balance, setBalance] = useState('');
  const [trm, setTrm] = useState('');
  const [trmUpdated, setTrmUpdated] = useState('');
  const [income, setIncome] = useState('');
  const [limitComida, setLimitComida] = useState('');
  const [limitSalidas, setLimitSalidas] = useState('');
  const [recurring, setRecurring] = useState<Recurring[]>([]);
  const [apiKey, setApiKeyText] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [aiMode, setAiMode] = useState<AiMode>('ahorro');
  const [testing, setTesting] = useState(false);
  const [aiUsd, setAiUsd] = useState(0);
  const [aiBudget, setAiBudget] = useState(String(DEFAULT_BUDGET_USD));
  const [autoApply, setAutoApply] = useState(false);
  const [kcalGoal, setKcalGoal] = useState('');
  // Estado de la copia de seguridad (la hace la app al salir; el PC la baja al instalar).
  const [backupInfo, setBackupInfo] = useState('');
  useEffect(() => {
    void getSetting(db, 'backup_last', '').then(setBackupInfo);
  }, [db]);
  const [kcalSuggested, setKcalSuggested] = useState(0);

  useEffect(() => {
    void (async () => {
      const acc = await getMainAccount(db);
      setAccount(acc);
      setBalance(acc ? String(acc.balance) : '');
      setTrm(await getSetting(db, 'trm', '4000'));
      setTrmUpdated(await getSetting(db, 'trm_updated_on', ''));
      setIncome(await getSetting(db, 'monthly_income', '0'));
      setRecurring(await getRecurring(db));
      const budgets = await getBudgets(db);
      setLimitComida(budgets.comida ? String(budgets.comida) : '');
      setLimitSalidas(budgets.salidas ? String(budgets.salidas) : '');
      setHasKey(!!(await getApiKey()));
      setAiMode(await getMode(db));
      setAiUsd(await getSpentUsd(db));
      setAiBudget(await getSetting(db, 'ai_budget_usd', String(DEFAULT_BUDGET_USD)));
      setAutoApply((await getSetting(db, 'auto_apply', '0')) === '1');
      const g = await getKcalGoal(db);
      setKcalSuggested(g.suggested);
      setKcalGoal(g.custom ? String(g.goal) : '');
    })();
  }, [db]);

  const save = async () => {
    const b = parseCopInput(balance);
    const t = parseCopInput(trm);
    const i = parseCopInput(income);
    if (b == null || !t) return Alert.alert('Revisa los valores', 'Saldo y TRM deben ser números.');
    if (account) await setAccountBalance(db, account.id, b);
    await setSetting(db, 'trm', String(t));
    await setSetting(db, 'monthly_income', String(i ?? 0));
    await setSetting(db, 'budget_comida', String(parseCopInput(limitComida) ?? 0));
    await setSetting(db, 'budget_salidas', String(parseCopInput(limitSalidas) ?? 0));
    await setSetting(db, 'ai_mode', aiMode);
    await setSetting(db, 'auto_apply', autoApply ? '1' : '0');
    await setSetting(db, 'kcal_goal', String(parseCopInput(kcalGoal) ?? 0));
    const budgetValue = Number(aiBudget.replace(',', '.'));
    await setSetting(db, 'ai_budget_usd', String(Number.isFinite(budgetValue) && budgetValue > 0 ? budgetValue : DEFAULT_BUDGET_USD));
    router.back();
  };

  /** La clave se guarda aparte, con confirmación, para que no dependa del resto del formulario. */
  const saveKey = async () => {
    const k = apiKey.trim();
    if (!k) return Alert.alert('Pega la clave primero', 'Cópiala completa desde OpenAI y pégala en el campo.');
    if (!k.startsWith('sk-')) return Alert.alert('Eso no parece una clave', 'Las claves de OpenAI empiezan por "sk-". Revisa que la copiaste completa.');
    await setApiKey(k);
    await setSetting(db, 'ai_key_status', 'untested');
    setApiKeyText('');
    setHasKey(true);
    Alert.alert('Clave guardada', 'Quedó cifrada en el teléfono. Toca "Probar conexión" para verificarla.');
  };

  const test = async () => {
    setTesting(true);
    const model = MODES[aiMode].models.chat;
    const r = await testConnection(model);
    if (r.usage) await addSpend(db, model, r.usage);
    setAiUsd(await getSpentUsd(db));
    setTesting(false);
    await setSetting(db, 'ai_key_status', r.ok ? 'ok' : 'error');
    Alert.alert(r.ok ? 'Funciona ✅' : 'No funcionó', r.message);
  };

  const trmValue = parseCopInput(trm) ?? 4000;

  return (
    <Screen>
      <Field
        label={`Saldo real de ${account?.name ?? 'la cuenta'}`}
        value={balance}
        onChangeText={setBalance}
        keyboardType="number-pad"
        hint={`${formatCop(parseCopInput(balance) ?? 0)} · corrige el saldo sin crear un movimiento`}
      />
      <Field
        label="Dólar (TRM en pesos)"
        value={trm}
        onChangeText={setTrm}
        keyboardType="number-pad"
        hint={
          trmUpdated
            ? `TRM oficial, actualizada sola el ${trmUpdated}. Se renueva una vez al día. Tu banco cobra un poco más que la TRM.`
            : 'Se actualiza sola una vez al día cuando hay internet.'
        }
      />
      <Field label="Ingreso mensual" value={income} onChangeText={setIncome} keyboardType="number-pad" hint={formatCop(parseCopInput(income) ?? 0)} />

      <SectionLabel>Lector de notificaciones</SectionLabel>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip label="Confirmar cada una" selected={!autoApply} onPress={() => setAutoApply(false)} />
        <Chip label="Aplicar automáticamente" selected={autoApply} onPress={() => setAutoApply(true)} />
      </View>
      <Text style={[T.small, { fontSize: 12 }]}>
        Automático: compras de Rappi/Falabella y movimientos de Bancolombia se registran solos. Lo dudoso igual va a Confirmar.
      </Text>

      <SectionLabel>Autonomía de Saiky</SectionLabel>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip label="Aplica solo lo seguro" selected={autonomy} onPress={() => void setAutonomyValue(true)} />
        <Chip label="Confirmar todo" selected={!autonomy} onPress={() => void setAutonomyValue(false)} />
      </View>
      <Text style={[T.small, { fontSize: 12 }]}>
        Seguro = comidas, marcadores, ejercicio, reseñas, retos, eventos y recuerdos: los pone sin preguntarte. Plata, saldos y borrados
        siempre te los confirma.
      </Text>

      <SectionLabel>Voz de Saiky</SectionLabel>
      <Text style={[T.small, { fontSize: 12 }]}>
        Voces del teléfono, gratis y sin internet. Toca una para escucharla. Si ves pocas, instala más en Ajustes del teléfono → Texto a voz (Google
        tiene voces en español más naturales).
      </Text>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Chip label="La de siempre" selected={!voice} onPress={() => void pickVoice('')} />
        {voices.map((v, i) => (
          <Chip
            key={v.identifier}
            label={`${v.language.replace('es-', '')} ${i + 1}${v.quality === Speech.VoiceQuality.Enhanced ? ' ★' : ''}`}
            selected={voice === v.identifier}
            onPress={() => void pickVoice(v.identifier)}
          />
        ))}
      </View>

      <SectionLabel>Hola Saiky (modo escucha)</SectionLabel>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip label="Escuchando" selected={wakeOn} onPress={() => void setWake(true)} />
        <Chip label="Apagado" selected={!wakeOn} onPress={() => void setWake(false)} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Chip label="«Oye asistente»" selected={phrase === 'oye_asistente'} onPress={() => void pickPhrase('oye_asistente')} />
        <Chip label="«Hola asistente» ★" selected={phrase === 'hola_asistente'} onPress={() => void pickPhrase('hola_asistente')} />
        <Chip label="«Hola Saiky» (experimental)" selected={phrase === 'saiky'} onPress={() => void pickPhrase('saiky')} />
      </View>
      <Text style={[T.small, { fontSize: 12 }]}>
        {wakeStatus().error ? `Último problema: ${wakeStatus().error}. ` : ''}
        {wakeBusy ||
          'Di «Hola Saiky» y se abre escuchando, sin tocar nada. El reconocimiento pasa dentro del celular (Vosk), sin mandar audio a ningún lado. Deja una notificación fija mientras escucha y gasta algo de batería: ideal manejando o con el celular cargando.'}
      </Text>

      <SectionLabel>Copia de seguridad</SectionLabel>
      <Text style={[T.small, { fontSize: 12 }]}>
        {backupInfo ? `Última copia: ${backupInfo}` : 'Todavía no hay copia.'} Se hace sola al salir de la app y tu PC la baja en cada instalación.
      </Text>
      <Btn
        label="Hacer copia ahora"
        variant="ghost"
        onPress={async () => {
          try {
            const r = await backupDb(db);
            setBackupInfo(r === 'ok' ? new Date().toISOString() : `falló: ${r}`);
          } catch (e) {
            setBackupInfo(`falló: ${e instanceof Error ? e.message : String(e)}`);
          }
        }}
      />

      <SectionLabel>Widget de inicio</SectionLabel>
      <Text style={[T.small, { fontSize: 12 }]}>Tu puntaje del día, lo que falta y un botón para hablarle a Saiky, en la pantalla de inicio.</Text>
      <Btn
        label="Agregar widget"
        variant="ghost"
        onPress={() => {
          const r = requestPinWidget();
          if (r !== 'pedido')
            Alert.alert('Widget', 'Ponlo a mano: mantén presionado un espacio vacío de la pantalla de inicio → Widgets → LiveOps · Hoy.');
        }}
      />

      <SectionLabel>Saiky en el panel rápido</SectionLabel>
      <Text style={[T.small, { fontSize: 12 }]}>
        Un botón junto al wifi y la linterna: lo tocas y Saiky abre escuchando. Hablas, te callas y él envía solo.
      </Text>
      <Btn
        label="Agregar botón de Saiky"
        variant="ghost"
        onPress={async () => {
          const r = await requestSaikyTile();
          const msg = {
            agregado: 'Listo: ya está en tu panel rápido.',
            ya_estaba: 'Ya lo tenías en el panel rápido.',
            rechazado: 'No se agregó. Puedes ponerlo a mano: baja el panel rápido → lápiz (editar) → arrastra "Saiky".',
            no_soportado: 'Tu Android no deja pedirlo desde la app. Ponlo a mano: baja el panel rápido → lápiz (editar) → arrastra "Saiky".',
            error: 'No se pudo pedir. Ponlo a mano: baja el panel rápido → lápiz (editar) → arrastra "Saiky".',
          }[r];
          Alert.alert('Saiky', msg);
        }}
      />

      <SectionLabel>Límites mensuales</SectionLabel>
      <Field
        label="Comida"
        value={limitComida}
        onChangeText={setLimitComida}
        keyboardType="number-pad"
        placeholder="600000"
        hint={limitComida ? formatCop(parseCopInput(limitComida) ?? 0) : 'Vacío = sin límite'}
      />
      <Field
        label="Salidas"
        value={limitSalidas}
        onChangeText={setLimitSalidas}
        keyboardType="number-pad"
        placeholder="300000"
        hint={limitSalidas ? formatCop(parseCopInput(limitSalidas) ?? 0) : 'Vacío = sin límite'}
      />

      <SectionLabel>Calorías</SectionLabel>
      <Field
        label="Meta diaria (kcal)"
        value={kcalGoal}
        onChangeText={setKcalGoal}
        keyboardType="number-pad"
        placeholder={String(kcalSuggested)}
        hint={`Vacío = sugerida: ${kcalSuggested.toLocaleString('es-CO')} kcal (tu gasto estimado − 500, para bajar grasa). Es una referencia; un nutricionista puede afinarla.`}
      />

      <SectionLabel>Asistente (OpenAI)</SectionLabel>
      <Field
        label={hasKey ? 'Clave API (guardada · escribe otra para cambiarla)' : 'Clave API de OpenAI'}
        value={apiKey}
        onChangeText={setApiKeyText}
        placeholder={hasKey ? '••••••••••••' : 'sk-...'}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        hint="Se guarda cifrada en el teléfono. Ponle un límite duro de gasto en tu proyecto de OpenAI."
      />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Btn label="Guardar clave" style={{ flex: 1 }} onPress={saveKey} />
        <Btn label={testing ? 'Probando…' : 'Probar conexión'} variant="ghost" style={{ flex: 1 }} onPress={test} />
      </View>
      <Text style={[T.small, { color: hasKey ? C.acid : C.amber }]}>
        {hasKey ? '● Clave guardada' : '● Sin clave: el asistente no puede responder'}
      </Text>

      <View style={{ gap: 6 }}>
        <Text style={T.label}>Modo de la IA</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(Object.keys(MODES) as AiMode[]).map((m) => (
            <Chip key={m} label={MODES[m].label} selected={aiMode === m} onPress={() => setAiMode(m)} />
          ))}
        </View>
        <Text style={[T.small, { fontSize: 12 }]}>{MODES[aiMode].description}</Text>
        <Text style={[T.small, { fontSize: 11, color: C.faint }]}>
          Chat: {MODES[aiMode].models.chat} · Fotos: {MODES[aiMode].models.vision} · Análisis: {MODES[aiMode].models.analysis}
        </Text>
      </View>
      <Field
        label="Tope de gasto (US$)"
        value={aiBudget}
        onChangeText={setAiBudget}
        keyboardType="decimal-pad"
        hint="La app deja de llamar a la IA al llegar aquí. Pon el mismo valor como límite duro en OpenAI."
      />
      <View style={{ gap: 6 }}>
        <Text style={T.small}>
          Gastado (estimado): <Text style={[T.num, { color: C.acid }]}>US${aiUsd.toFixed(3)}</Text> de US${aiBudget}
        </Text>
        <HpBar ratio={Math.min(1, aiUsd / (Number(aiBudget.replace(',', '.')) || DEFAULT_BUDGET_USD))} color={C.acid} />
      </View>
      {hasKey ? (
        <Btn
          label="Borrar clave"
          variant="ghost"
          onPress={async () => {
            await setApiKey('');
            setHasKey(false);
          }}
        />
      ) : null}

      <Btn label="Guardar" onPress={save} />

      <SectionLabel>Fijos registrados</SectionLabel>
      <Panel>
        {recurring.map((r, i) => (
          <View
            key={r.id}
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              paddingVertical: 7,
              borderTopWidth: i === 0 ? 0 : 1,
              borderTopColor: C.line,
            }}>
            <View style={{ flex: 1 }}>
              <Text style={T.body}>{r.name}</Text>
              <Text style={[T.small, { fontSize: 12 }]}>
                {r.pay_with}
                {r.every_months > 1 ? ` · cada ${r.every_months} meses` : ''}
                {r.variable ? ' · variable' : ''}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={[T.num, { color: C.text }]}>{formatMoney(r.amount_minor, r.currency)}</Text>
              {r.currency === 'USD' ? (
                <Text style={[T.small, { fontSize: 12 }]}>≈ {formatCop(toCop(r.amount_minor, r.currency, trmValue))}</Text>
              ) : null}
            </View>
          </View>
        ))}
      </Panel>
    </Screen>
  );
}
