import type { WallpaperId } from '../types/dashboard';

export interface WallpaperDefinition {
  id: WallpaperId;
  name: string;
  category: 'Pop Culture' | 'Movie Posters' | 'Animated' | 'Minimal' | 'Personal';
  description: string;
  image?: string;
  isPortraitPoster?: boolean;
  isAnimatedCanvas?: boolean;
  previewClass?: string;
}

export const WALLPAPERS: WallpaperDefinition[] = [
  {
    id: 'blade-runner',
    name: 'Neo-Noir 2049',
    category: 'Pop Culture',
    description: 'Rainy futuristic skyline',
    image: '/src/assets/images/wallpaper_blade_runner_1797634261617.jpg',
  },
  {
    id: 'matrix-rain',
    name: 'Matrix Rain',
    category: 'Animated',
    description: 'Digital phosphor cascade',
    isAnimatedCanvas: true,
    previewClass: 'bg-[#030a06]',
  },
  {
    id: 'dune-arrakis',
    name: 'Twin Moons Dune',
    category: 'Pop Culture',
    description: 'Desert twilight dunes',
    image: '/src/assets/images/wallpaper_dune_arrakis_1797634262013.jpg',
  },
  {
    id: 'interstellar',
    name: 'Event Horizon',
    category: 'Pop Culture',
    description: 'Luminous accretion ring',
    image: '/src/assets/images/wallpaper_interstellar_cosmos_1797634261710.jpg',
  },
  {
    id: 'ghibli-twilight',
    name: 'Coastal Dusk',
    category: 'Pop Culture',
    description: 'Painted anime bay twilight',
    image: '/src/assets/images/wallpaper_ghibli_twilight_1797634262802.jpg',
  },
  {
    id: 'poster-noir',
    name: 'Midnight Noir',
    category: 'Movie Posters',
    description: 'Classic cinema poster art',
    image: '/src/assets/images/wallpaper_cinema_noir_1797634262458.jpg',
    isPortraitPoster: true,
  },
  {
    id: 'poster-monolith',
    name: 'Monolith Odyssey',
    category: 'Movie Posters',
    description: 'Retro sci-fi poster art',
    image: '/src/assets/images/wallpaper_retro_scifi_1797634262742.jpg',
    isPortraitPoster: true,
  },
  {
    id: 'starfield',
    name: 'Hyperspace Drift',
    category: 'Animated',
    description: 'Gentle deep-space starfield',
    isAnimatedCanvas: true,
    previewClass: 'bg-[#05070e]',
  },
  {
    id: 'tron-grid',
    name: 'Neon Grid',
    category: 'Pop Culture',
    description: 'Zero-CPU geometric grid',
    previewClass: 'bg-tron-grid',
  },
  {
    id: 'outrun-sunset',
    name: '80s Horizon',
    category: 'Pop Culture',
    description: 'Zero-CPU synthwave dusk',
    previewClass: 'bg-outrun-sunset',
  },
  {
    id: 'obsidian',
    name: 'Pure Obsidian',
    category: 'Minimal',
    description: 'Fastest for older iPads',
    previewClass: 'bg-[#07090d]',
  },
  {
    id: 'google-photos',
    name: 'Google Photos',
    category: 'Personal',
    description: 'Pick from your albums',
    previewClass: 'bg-gradient-to-br from-[#1a2234] via-[#101827] to-[#0a0d14]',
  },
  {
    id: 'google-album',
    name: 'Drive Albums',
    category: 'Personal',
    description: 'Your Google Drive photos',
    previewClass: 'bg-gradient-to-br from-[#0f172a] via-[#111827] to-[#0a0d14]',
  },
  {
    id: 'custom-album',
    name: 'Local Photos',
    category: 'Personal',
    description: 'Device uploads & links',
    previewClass: 'bg-[#10141c]',
  },
];

export function getWallpaperById(id: WallpaperId): WallpaperDefinition {
  return WALLPAPERS.find((w) => w.id === id) || WALLPAPERS[0];
}
