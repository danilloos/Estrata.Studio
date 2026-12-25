import { StatusBar } from "expo-status-bar";
import { StyleSheet, Text, View } from "react-native";
import { VERSAO } from "./src/versao";

export default function App() {
  return (
    <View style={styles.tela}>
      <Text style={styles.titulo}>Estrata Campo</Text>
      <Text style={styles.versao}>Versão {VERSAO}</Text>
      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  tela: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#ffffff" },
  titulo: { fontSize: 28, fontWeight: "600" },
  versao: { marginTop: 8, fontSize: 16, color: "#555555" },
});
