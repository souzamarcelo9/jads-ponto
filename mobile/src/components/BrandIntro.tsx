/**
 * Abertura com a ilustração da marca do cliente, exibida por ~2 s ao abrir o app
 * (depois do splash nativo). Some sozinha com um fade; um toque pula.
 */
import { useEffect, useRef, useState } from 'react';
import { Animated, Image, Pressable, Text, useWindowDimensions } from 'react-native';
import { BRAND_ASSETS } from '../brand/assets';
import { APP_BRAND } from '../lib/config';

export function BrandIntro({ durationMs = 2000 }: { durationMs?: number }) {
  const [visible, setVisible] = useState(!!BRAND_ASSETS.intro);
  const opacity = useRef(new Animated.Value(1)).current;
  const { width, height } = useWindowDimensions();

  function hide() {
    Animated.timing(opacity, { toValue: 0, duration: 350, useNativeDriver: true }).start(() => setVisible(false));
  }

  useEffect(() => {
    if (!visible) return;
    const id = setTimeout(hide, durationMs);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!visible || !BRAND_ASSETS.intro) return null;
  const imgW = Math.min(width * 0.9, 460);
  return (
    <Animated.View
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity, backgroundColor: APP_BRAND.backgroundColor, zIndex: 100 }}
    >
      <Pressable onPress={hide} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }} accessibilityLabel="Pular abertura">
        <Image source={BRAND_ASSETS.intro} style={{ width: imgW, height: Math.min(imgW * (1415 / 1110), height * 0.62) }} resizeMode="contain" />
        <Text style={{ marginTop: 18, fontSize: 28, fontWeight: '800', color: APP_BRAND.secondaryColor }}>{APP_BRAND.appName}</Text>
        <Text style={{ marginTop: 4, fontSize: 15, color: APP_BRAND.primaryColor }}>Registro de ponto eletrônico</Text>
      </Pressable>
    </Animated.View>
  );
}
