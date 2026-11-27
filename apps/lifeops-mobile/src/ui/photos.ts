import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Alert } from 'react-native';

/** Abre cámara o galería y devuelve la URI temporal (o null si se cancela). */
export async function pickImage(source: 'camera' | 'library', aspect: [number, number] = [1, 1]): Promise<string | null> {
  try {
    if (source === 'camera') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Sin cámara', 'Dale permiso de cámara a LiveOps en Ajustes.');
        return null;
      }
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6, allowsEditing: true, aspect };
    const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    return result.canceled ? null : result.assets[0].uri;
  } catch (e) {
    Alert.alert('No se pudo abrir', e instanceof Error ? e.message : String(e));
    return null;
  }
}

/** Copia la foto a la carpeta privada de la app para que no se pierda si se borra de la galería. */
export function persistPhoto(uri: string, folder: string): string {
  const dir = new Directory(Paths.document, folder);
  dir.create({ idempotent: true, intermediates: true });
  const target = new File(dir, `${folder}-${Date.now()}.jpg`);
  new File(uri).copySync(target);
  return target.uri;
}
