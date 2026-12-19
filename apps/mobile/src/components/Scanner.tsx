import { CameraView, useCameraPermissions } from "expo-camera";
import { useRef } from "react";
import { Modal, Text, View } from "react-native";
import { useI18n } from "@/lib/i18n";
import { colors } from "@/lib/theme";
import { Button, styles } from "./ui";

const TYPES = ["ean13", "ean8", "upc_a", "upc_e", "code128", "code39", "itf14", "qr"] as const;

/** Scan par l'appareil photo. Le même code n'est pas relu pendant 1,5 s pour éviter les doubles ajouts. */
export function Scanner({ visible, onScan, onClose }: { visible: boolean; onScan: (code: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const [permission, requestPermission] = useCameraPermissions();
  const last = useRef<{ code: string; at: number }>({ code: "", at: 0 });

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "#000" }}>
        {permission?.granted ? (
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: [...TYPES] }}
            onBarcodeScanned={({ data }) => {
              const now = Date.now();
              if (data === last.current.code && now - last.current.at < 1500) return;
              last.current = { code: data, at: now };
              onScan(data);
            }}
          />
        ) : (
          <View style={[styles.pad, { flex: 1, justifyContent: "center", backgroundColor: colors.bg }]}>
            <Text style={styles.h2}>{t("cameraDenied")}</Text>
            <Button title={t("allowCamera")} onPress={requestPermission} />
          </View>
        )}
        <View style={{ position: "absolute", bottom: 40, left: 24, right: 24 }}>
          <Button title={t("close")} variant="ghost" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}
