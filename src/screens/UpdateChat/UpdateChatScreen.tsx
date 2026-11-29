import React, {useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';

import {
  applyDeclarative,
  rollbackDeclarative,
} from '../../services/updateChat/declarative';
import {proposeUpdate} from '../../services/updateChat/propose';

/** Local self-improvement only. Nothing is sent to a server. */
export const UpdateChatScreen = () => {
  const [text, setText] = useState('');
  const [status, setStatus] = useState(
    'Pedí un cambio local. Se valida, se guarda un respaldo y se promueve solo si la relectura coincide.',
  );
  const [diff, setDiff] = useState('');
  const [pending, setPending] = useState<ReturnType<typeof proposeUpdate> | null>(null);

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Aprendizaje local</Text>
      <Text style={styles.body}>{status}</Text>
      <TextInput
        style={styles.input}
        value={text}
        onChangeText={setText}
        placeholder="hacé la voz más rápida, o prompt: respondé en rioplatense"
        placeholderTextColor="#888"
        multiline
      />
      <Pressable
        style={styles.button}
        onPress={() => {
          const proposal = proposeUpdate(text);
          if (proposal.tier !== 1) {
            setPending(null);
            setDiff(proposal.diff);
            setStatus(
              'Eso no entra en la capa local (voz, color, prompt). No hay actualización remota.',
            );
            return;
          }
          setPending(proposal);
          setDiff(proposal.diff);
          setStatus(proposal.summary);
        }}>
        <Text style={styles.buttonText}>Revisar</Text>
      </Pressable>
      {diff ? <Text style={styles.diff}>{diff}</Text> : null}
      {pending?.tier === 1 ? (
        <Pressable
          style={styles.button}
          onPress={async () => {
            try {
              await applyDeclarative(pending.patch);
              setStatus(`Promovido: ${pending.summary}`);
              setPending(null);
            } catch (error) {
              setStatus(error instanceof Error ? error.message : String(error));
            }
          }}>
          <Text style={styles.buttonText}>Confirmar</Text>
        </Pressable>
      ) : null}
      <Pressable
        style={styles.secondary}
        onPress={async () => {
          try {
            await rollbackDeclarative();
            setStatus('Se restauró el respaldo anterior.');
          } catch (error) {
            setStatus(error instanceof Error ? error.message : String(error));
          }
        }}>
        <Text style={styles.buttonText}>Deshacer último cambio</Text>
      </Pressable>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#000'},
  content: {padding: 16, gap: 10},
  title: {color: '#fff', fontSize: 18, fontWeight: '600'},
  body: {color: '#ddd'},
  diff: {color: '#9ad', fontSize: 13},
  input: {
    borderWidth: 1,
    borderColor: '#333',
    borderRadius: 12,
    color: '#fff',
    padding: 12,
    minHeight: 72,
  },
  button: {backgroundColor: '#1c1c1c', borderRadius: 12, padding: 12},
  secondary: {backgroundColor: '#111', borderRadius: 12, padding: 12},
  buttonText: {color: '#fff'},
});
