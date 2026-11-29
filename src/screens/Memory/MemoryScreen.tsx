import React, {useCallback, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {NativeModules} from 'react-native';
import {pick} from '@react-native-documents/picker';

const memory = NativeModules.OrbeExtras as {
  memoryAdd: (text: string) => Promise<string>;
  memorySearch: (query: string) => Promise<string>;
  memoryList: () => Promise<string>;
  memoryDelete: (id: number) => Promise<string>;
  memoryReplace: (id: number, text: string) => Promise<string>;
  memoryImport: (json: string) => Promise<string>;
  memoryRollback: () => Promise<string>;
  indexPdf: (path: string) => Promise<string>;
};

type Row = {id: number; text: string; distance?: number};

export const MemoryScreen = () => {
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [status, setStatus] = useState('Los cambios pasan por un respaldo sqlite-vec.');

  const show = useCallback((raw: string) => {
    setRows(JSON.parse(raw) as Row[]);
  }, []);

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Memoria</Text>
      <Text style={styles.body}>{status}</Text>
      <TextInput
        style={styles.input}
        value={text}
        onChangeText={setText}
        placeholder="Un hecho o una búsqueda"
        placeholderTextColor="#888"
      />
      <View style={styles.row}>
        <Pressable
          style={styles.button}
          onPress={async () => {
            try {
              const id = await memory.memoryAdd(text);
              setStatus(`Guardado #${id}`);
              setText('');
              show(await memory.memoryList());
            } catch (error) {
              setStatus(error instanceof Error ? error.message : String(error));
            }
          }}>
          <Text style={styles.buttonText}>Guardar</Text>
        </Pressable>
        <Pressable
          style={styles.button}
          onPress={async () => {
            try {
              show(await memory.memorySearch(text));
            } catch (error) {
              setStatus(error instanceof Error ? error.message : String(error));
            }
          }}>
          <Text style={styles.buttonText}>Buscar</Text>
        </Pressable>
        <Pressable
          style={styles.button}
          onPress={async () => {
            try {
              setStatus(await memory.memoryRollback());
              show(await memory.memoryList());
            } catch (error) {
              setStatus(error instanceof Error ? error.message : String(error));
            }
          }}>
          <Text style={styles.buttonText}>Deshacer</Text>
        </Pressable>
        <Pressable
          style={styles.button}
          onPress={async () => {
            try {
              const [file] = await pick({type: ['application/pdf']});
              const path = decodeURIComponent(String(file.uri).replace(/^file:\/\//, ''));
              setStatus(`PDF: ${await memory.indexPdf(path)} fragmentos`);
              show(await memory.memoryList());
            } catch (error) {
              setStatus(error instanceof Error ? error.message : String(error));
            }
          }}>
          <Text style={styles.buttonText}>Indexar PDF</Text>
        </Pressable>
      </View>
      <Pressable
        style={styles.button}
        onPress={async () => {
          const raw = await memory.memoryList();
          const lines = (JSON.parse(raw) as Row[]).map(row => row.text);
          setText(JSON.stringify(lines));
          setStatus('Exportado en el campo. Pegalo para importar.');
        }}>
        <Text style={styles.buttonText}>Exportar</Text>
      </Pressable>
      <Pressable
        style={styles.button}
        onPress={async () => {
          try {
            const count = await memory.memoryImport(text);
            setStatus(`Importados ${count}. Si fallaba la validación, se restauró el respaldo.`);
            show(await memory.memoryList());
          } catch (error) {
            setStatus(error instanceof Error ? error.message : String(error));
          }
        }}>
        <Text style={styles.buttonText}>Importar JSON</Text>
      </Pressable>
      {rows.map(row => (
        <View key={row.id} style={styles.card}>
          <Text style={styles.body}>
            #{row.id} {row.text}
            {row.distance != null ? ` (${row.distance.toFixed(3)})` : ''}
          </Text>
          <Pressable
            onPress={async () => {
              await memory.memoryDelete(row.id);
              show(await memory.memoryList());
            }}>
            <Text style={styles.link}>Borrar</Text>
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#000'},
  content: {padding: 16, gap: 8},
  title: {color: '#fff', fontSize: 18, fontWeight: '600'},
  body: {color: '#ddd'},
  input: {borderWidth: 1, borderColor: '#333', borderRadius: 12, color: '#fff', padding: 12},
  row: {flexDirection: 'row', gap: 8},
  button: {backgroundColor: '#1c1c1c', borderRadius: 12, padding: 12},
  buttonText: {color: '#fff'},
  card: {borderWidth: 1, borderColor: '#333', borderRadius: 12, padding: 12, gap: 6},
  link: {color: '#f88'},
});
