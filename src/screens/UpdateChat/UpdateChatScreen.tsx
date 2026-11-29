import React, {useState} from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import DeviceInfo from 'react-native-device-info';
import {NativeModules} from 'react-native';

import {applyDeclarative, rollbackDeclarative} from '../../services/updateChat/declarative';
import {
  REPO,
  commitFiles,
  createBranch,
  createIssue,
  deleteBranch,
  dispatchSelfUpdate,
  getLatestRelease,
  mergePullRequest,
  openPullRequest,
  pollDeviceFlow,
  readGithubToken,
  revokeGithubToken,
  revertCommit,
  saveGithubToken,
  startDeviceFlow,
} from '../../services/updateChat/github';
import {proposeUpdate, type Proposal} from '../../services/updateChat/propose';

type LogItem = {
  id: string;
  summary: string;
  undo?: () => Promise<void>;
};

const native = NativeModules.OrbeExtras as {
  downloadReleaseApk: (url: string, token: string, sha256: string) => Promise<string>;
  installApk: (path: string) => Promise<boolean>;
  speak: (text: string, speed: number) => Promise<number>;
};

export const UpdateChatScreen = () => {
  const [text, setText] = useState('');
  const [log, setLog] = useState<string>('Escribí un cambio. Nada se aplica sin confirmar.');
  const [pending, setPending] = useState<Proposal | null>(null);
  const [clientId, setClientId] = useState('');
  const [pat, setPat] = useState('');
  const [userCode, setUserCode] = useState('');
  const [history, setHistory] = useState<LogItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [mergeNumber, setMergeNumber] = useState<number | null>(null);

  const token = async () => {
    const stored = await readGithubToken();
    if (!stored) {
      throw new Error('No hay token. Conectá GitHub o pegá un PAT.');
    }
    return stored;
  };

  const pushHistory = (item: LogItem) => setHistory(prev => [item, ...prev]);

  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      if (mergeNumber) {
        const auth = await token();
        await mergePullRequest(auth, mergeNumber);
        pushHistory({id: String(Date.now()), summary: `Merge PR #${mergeNumber}`});
        setLog(`PR #${mergeNumber} mergeado.`);
        setMergeNumber(null);
        setPending(null);
        return;
      }
      if (pending.tier === 1) {
        await applyDeclarative(pending.patch);
        pushHistory({
          id: String(Date.now()),
          summary: pending.summary,
          undo: rollbackDeclarative,
        });
        setLog(`Aplicado en el teléfono: ${pending.summary}`);
      } else if (pending.kind === 'dispatch') {
        const auth = await token();
        await createIssue(auth, 'Pedido del chat', pending.requestText);
        await dispatchSelfUpdate(auth, pending.requestText);
        pushHistory({id: String(Date.now()), summary: pending.summary});
        setLog('Issue creado y self-update.yml disparado. El workflow tiene que estar en main para que GitHub lo liste.');
      } else {
        const auth = await token();
        const branch = `orbe-update-${Date.now()}`;
        await createBranch(auth, branch);
        const committed = await commitFiles(
          auth,
          branch,
          pending.summary,
          pending.files || [],
        );
        const pr = await openPullRequest(auth, branch, pending.summary, pending.diff);
        pushHistory({
          id: String(Date.now()),
          summary: `PR #${pr.number} ${branch}`,
          undo: async () => {
            await revertCommit(auth, branch, committed.parentSha);
            await deleteBranch(auth, branch);
          },
        });
        setLog(`PR #${pr.number} abierto. El merge es un botón aparte.`);
        setPending(null);
        setText('');
        return;
      }
      setPending(null);
      setText('');
    } catch (error) {
      setLog(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Chat de actualizaciones</Text>
      <Text style={styles.body}>{log}</Text>
      <TextInput
        style={styles.input}
        value={text}
        onChangeText={setText}
        placeholder="hacé la voz más rápida, o pegá un pedido de código"
        placeholderTextColor="#888"
        multiline
      />
      <Pressable
        style={styles.button}
        onPress={() => setPending(proposeUpdate(text))}
        disabled={busy}>
        <Text style={styles.buttonText}>Preparar cambio</Text>
      </Pressable>
      <Pressable
        style={styles.button}
        onPress={() => native.speak('Probando la voz de Piper', 1).catch(error => setLog(String(error)))}>
        <Text style={styles.buttonText}>Probar voz Piper</Text>
      </Pressable>

      {pending ? (
        <View style={styles.sheet}>
          <Text style={styles.title}>Confirmar</Text>
          <Text style={styles.body}>{pending.summary}</Text>
          <Text style={styles.diff}>{pending.diff}</Text>
          <Pressable style={styles.button} onPress={confirm} disabled={busy}>
            <Text style={styles.buttonText}>Confirmar y aplicar</Text>
          </Pressable>
          <Pressable
            style={styles.secondary}
            onPress={() => {
              setPending(null);
              setMergeNumber(null);
            }}>
            <Text style={styles.buttonText}>Cancelar</Text>
          </Pressable>
        </View>
      ) : null}

      <Text style={styles.title}>GitHub</Text>
      <Text style={styles.body}>
        PAT fino solo para {REPO}: Contents, Pull requests, Issues y Actions en lectura y escritura. O Device Flow (hace falta el client id de una OAuth app; no se guarda un client secret).
      </Text>
      <TextInput
        style={styles.input}
        value={pat}
        onChangeText={setPat}
        placeholder="github_pat_..."
        placeholderTextColor="#888"
        autoCapitalize="none"
      />
      <Pressable
        style={styles.button}
        onPress={async () => {
          await saveGithubToken(pat);
          setPat('');
          setLog('Token guardado en el Keystore.');
        }}>
        <Text style={styles.buttonText}>Guardar PAT</Text>
      </Pressable>
      <TextInput
        style={styles.input}
        value={clientId}
        onChangeText={setClientId}
        placeholder="OAuth client id"
        placeholderTextColor="#888"
        autoCapitalize="none"
      />
      <Pressable
        style={styles.button}
        onPress={async () => {
          try {
            const flow = await startDeviceFlow(clientId.trim());
            setUserCode(`${flow.user_code} ${flow.verification_uri}`);
            await Linking.openURL(flow.verification_uri);
            const timer = setInterval(async () => {
              const polled = await pollDeviceFlow(clientId.trim(), flow.device_code);
              if (polled.access_token) {
                clearInterval(timer);
                await saveGithubToken(polled.access_token);
                setLog('Device Flow listo. Token en el Keystore.');
              }
            }, (flow.interval || 5) * 1000);
          } catch (error) {
            setLog(error instanceof Error ? error.message : String(error));
          }
        }}>
        <Text style={styles.buttonText}>Device Flow</Text>
      </Pressable>
      {userCode ? <Text style={styles.body}>{userCode}</Text> : null}
      <Pressable
        style={styles.secondary}
        onPress={async () => {
          await revokeGithubToken();
          setLog('Token borrado de este teléfono. Revocalo también en GitHub si era un PAT.');
        }}>
        <Text style={styles.buttonText}>Cerrar sesión</Text>
      </Pressable>
      <Pressable
        style={styles.button}
        onPress={async () => {
          try {
            const auth = await token();
            const release = await getLatestRelease(auth);
            const current = Number(DeviceInfo.getBuildNumber());
            if (!release.assetUrl || !release.sha256 || release.versionCode == null) {
              setLog('El último release no trae versionCode, sha256 y un APK.');
              return;
            }
            if (release.versionCode <= current) {
              setLog(`Ya estás en ${current}. El release es ${release.versionCode}.`);
              return;
            }
            const path = await native.downloadReleaseApk(release.assetUrl, auth, release.sha256);
            await native.installApk(path);
            setLog('El sistema va a pedir confirmación para instalar.');
          } catch (error) {
            setLog(error instanceof Error ? error.message : String(error));
          }
        }}>
        <Text style={styles.buttonText}>Buscar release e instalar</Text>
      </Pressable>
      <Pressable
        style={styles.secondary}
        onPress={async () => {
          const number = Number(text);
          if (!number) {
            setLog('Escribí el número del PR para mergearlo.');
            return;
          }
          setMergeNumber(number);
          setPending({
            tier: 2,
            kind: 'dispatch',
            summary: `Merge del PR #${number}`,
            diff: 'Esto mezcla el PR en main. Solo corre si confirmás.',
            requestText: String(number),
          });
        }}>
        <Text style={styles.buttonText}>Mergear PR (número en el campo)</Text>
      </Pressable>

      <Text style={styles.title}>Historial</Text>
      {history.map(item => (
        <View key={item.id} style={styles.row}>
          <Text style={styles.body}>{item.summary}</Text>
          {item.undo ? (
            <Pressable
              onPress={async () => {
                await item.undo?.();
                setLog(`Revertido: ${item.summary}`);
              }}>
              <Text style={styles.link}>Deshacer</Text>
            </Pressable>
          ) : null}
        </View>
      ))}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#000'},
  content: {padding: 16, gap: 8},
  title: {color: '#fff', fontSize: 18, fontWeight: '600'},
  body: {color: '#ddd', fontSize: 14},
  diff: {color: '#9ad', fontFamily: 'monospace', fontSize: 12},
  input: {
    borderWidth: 1,
    borderColor: '#333',
    borderRadius: 12,
    color: '#fff',
    padding: 12,
    minHeight: 48,
  },
  button: {backgroundColor: '#1c1c1c', borderRadius: 12, padding: 12},
  secondary: {backgroundColor: '#111', borderRadius: 12, padding: 12},
  buttonText: {color: '#fff'},
  sheet: {borderWidth: 1, borderColor: '#444', borderRadius: 16, padding: 12, gap: 8},
  row: {flexDirection: 'row', justifyContent: 'space-between', gap: 8},
  link: {color: '#8cf'},
});
