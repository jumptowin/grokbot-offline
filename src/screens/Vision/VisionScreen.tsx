import React, {useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {launchImageLibrary} from 'react-native-image-picker';
import {NativeModules} from 'react-native';

const vision = NativeModules.OrbeExtras as {
  classifyImage: (path: string) => Promise<string>;
};

export const VisionScreen = () => {
  const [label, setLabel] = useState('Elegí una foto. LiteRT corre MobileNet en el teléfono.');

  return (
    <View style={styles.root}>
      <Text style={styles.title}>Visión</Text>
      <Text style={styles.body}>{label}</Text>
      <Pressable
        style={styles.button}
        onPress={async () => {
          const picked = await launchImageLibrary({mediaType: 'photo'});
          const uri = picked.assets?.[0]?.uri;
          if (!uri) return;
          const path = uri.replace(/^file:\/\//, '');
          try {
            setLabel(await vision.classifyImage(path));
          } catch (error) {
            setLabel(error instanceof Error ? error.message : String(error));
          }
        }}>
        <Text style={styles.buttonText}>Elegir imagen</Text>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#000', padding: 16, gap: 12},
  title: {color: '#fff', fontSize: 18, fontWeight: '600'},
  body: {color: '#ddd', fontSize: 16},
  button: {backgroundColor: '#1c1c1c', borderRadius: 12, padding: 14},
  buttonText: {color: '#fff'},
});
