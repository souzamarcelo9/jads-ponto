/**
 * Imagens de cada marca white-label, empacotadas no app (funcionam offline e aparecem na hora).
 * O React Native exige require() com caminho fixo, por isso cada marca é listada aqui.
 * Para um novo cliente: crie brands/<marca>/ e acrescente uma entrada abaixo.
 */
import Constants from 'expo-constants';
import type { ImageSourcePropType } from 'react-native';

interface BrandAssets {
  /** Logo horizontal exibido no topo do login (PNG transparente). */
  loginLogo: ImageSourcePropType | null;
  /** Ilustração da abertura (logo após o splash nativo). */
  intro: ImageSourcePropType | null;
}

const ASSETS: Record<string, BrandAssets> = {
  jads: { loginLogo: null, intro: null },
  nucleo: {
    loginLogo: require('../../brands/nucleo/logo.png'),
    intro: require('../../brands/nucleo/intro.png'),
  },
};

const brandId = (Constants.expoConfig?.extra as { brandId?: string } | undefined)?.brandId ?? 'jads';
export const BRAND_ASSETS: BrandAssets = ASSETS[brandId] ?? ASSETS.jads;
