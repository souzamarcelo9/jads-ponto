/**
 * Painel de confirmação do ponto com mapa: mostra onde o ponto será registrado,
 * a precisão do GPS e a cerca do local de trabalho antes de o colaborador confirmar.
 */
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native';
import MapView, { Circle, Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { matchGeofence } from '../../../shared/geo';
import type { Employee, TenantSettings, WorkLocation } from '../../../shared/types';
import { trustedNow } from '../lib/clock';
import { getPunchLocation, type PunchLocation } from '../lib/punch';
import { DARK_MAP_STYLE, useTheme } from '../lib/theme';
import { Button } from './ui';

const DELTA = 0.004; // ~400 m de altura de mapa

export function PunchConfirmSheet({
  visible,
  employee,
  settings,
  locations,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  employee: Employee;
  settings: TenantSettings;
  locations: WorkLocation[];
  onCancel: () => void;
  onConfirm: (location: PunchLocation | null) => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const map = useRef<MapView>(null);
  const [loading, setLoading] = useState(true);
  const [location, setLocation] = useState<PunchLocation | null>(null);
  const [now, setNow] = useState(trustedNow().ms);

  const allowed = (employee.locationIds?.length ? locations.filter((l) => employee.locationIds.includes(l.id)) : locations).filter(
    (l) => l.active !== false,
  );

  async function locate() {
    setLoading(true);
    const loc = await getPunchLocation();
    setLocation(loc);
    setLoading(false);
    const center = loc ?? allowed[0];
    if (center) map.current?.animateToRegion({ latitude: center.lat, longitude: center.lng, latitudeDelta: DELTA, longitudeDelta: DELTA }, 400);
  }

  useEffect(() => {
    if (!visible) return;
    setLocation(null);
    void locate();
    const id = setInterval(() => setNow(trustedNow().ms), 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const fence = location && allowed.length ? matchGeofence(location, allowed) : null;
  const fenceLoc = fence?.locationId ? allowed.find((l) => l.id === fence.locationId) : null;
  const blocked = settings.requireGeofence && (!location || (fence !== null && !fence.inside));

  let status: { text: string; color: string };
  if (loading) status = { text: 'Obtendo sua localização…', color: t.muted };
  else if (!location) status = { text: 'Localização indisponível. Ative o GPS e a permissão de localização.', color: t.warning };
  else if (!fence) status = { text: `Localização obtida (precisão de ${Math.round(location.accuracy ?? 0)} m).`, color: t.success };
  else if (fence.inside) status = { text: `Você está em ${fenceLoc?.name ?? 'local permitido'} (precisão de ${Math.round(location.accuracy ?? 0)} m).`, color: t.success };
  else status = { text: `Você está a ${fence.distanceM} m de ${fenceLoc?.name ?? 'local permitido'}.`, color: settings.requireGeofence ? t.danger : t.warning };

  const center = location ?? allowed[0] ?? { lat: -23.55, lng: -46.63 };
  const time = new Date(now).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1 }} onPress={onCancel} accessibilityLabel="Fechar" />
        <View
          style={{
            backgroundColor: t.card,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            paddingBottom: insets.bottom + 16,
            overflow: 'hidden',
          }}
        >
          <View style={{ alignItems: 'center', paddingTop: 12 }}>
            <View style={{ width: 44, height: 5, borderRadius: 3, backgroundColor: t.border }} />
          </View>
          <View style={{ paddingHorizontal: 24, paddingTop: 18, paddingBottom: 14, gap: 6 }}>
            <Text style={{ fontSize: 22, fontWeight: '800', color: t.text }}>Registrar ponto?</Text>
            <Text style={{ fontSize: 15, color: t.muted }}>O ponto será registrado na localização mostrada no mapa abaixo.</Text>
            <Text style={{ fontSize: 30, fontWeight: '800', color: t.text, fontVariant: ['tabular-nums'], marginTop: 4 }}>{time}</Text>
          </View>

          <View style={{ height: 300 }}>
            <MapView
              ref={map}
              style={{ flex: 1 }}
              provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
              initialRegion={{ latitude: center.lat, longitude: center.lng, latitudeDelta: DELTA, longitudeDelta: DELTA }}
              customMapStyle={t.dark ? DARK_MAP_STYLE : []}
              userInterfaceStyle={t.dark ? 'dark' : 'light'}
              toolbarEnabled={false}
              showsCompass={false}
              rotateEnabled={false}
              pitchEnabled={false}
            >
              {allowed.map((l) => (
                <Circle
                  key={l.id}
                  center={{ latitude: l.lat, longitude: l.lng }}
                  radius={l.radiusM}
                  strokeColor={`${t.success}CC`}
                  fillColor={`${t.success}22`}
                  strokeWidth={2}
                />
              ))}
              {location ? (
                <>
                  <Circle
                    center={{ latitude: location.lat, longitude: location.lng }}
                    radius={Math.max(location.accuracy ?? 15, 15)}
                    strokeColor="#3B82F655"
                    fillColor="#3B82F633"
                  />
                  <Marker coordinate={{ latitude: location.lat, longitude: location.lng }} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
                    <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: '#3B82F6', borderWidth: 3, borderColor: '#FFFFFF' }} />
                  </Marker>
                </>
              ) : null}
            </MapView>
            {loading ? (
              <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
                <ActivityIndicator size="large" color={t.primary} />
              </View>
            ) : null}
            <Pressable
              onPress={locate}
              accessibilityLabel="Atualizar localização"
              style={{ position: 'absolute', top: 12, right: 12, width: 44, height: 44, borderRadius: 8, backgroundColor: t.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: t.border }}
            >
              <Text style={{ fontSize: 22, color: t.text }}>◎</Text>
            </Pressable>
          </View>

          <View style={{ paddingHorizontal: 24, paddingTop: 14, gap: 12 }}>
            <Text style={{ color: status.color, fontSize: 14, fontWeight: '600' }}>{status.text}</Text>
            <Button title="Registrar ponto" big disabled={loading || blocked} onPress={() => onConfirm(location)} />
            <Button title="Descartar" variant="ghost" onPress={onCancel} />
          </View>
        </View>
      </View>
    </Modal>
  );
}
