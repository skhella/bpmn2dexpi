/**
 * Colour themes of the app chrome and the canvas.
 *
 * Two families: `plain` for everyday work and figures, `fun` for the same app
 * in brighter clothes (rounder shapes, a picture on every process step). The
 * colours themselves live in themes.css, keyed by the data-theme attribute
 * this module writes on the root element.
 *
 * Themes only change what is on screen. The renderer keeps writing the
 * standard colours into the diagram's SVG, so an exported SVG looks the same
 * whichever theme is on.
 */

export type Look = 'plain' | 'fun';

export interface Theme {
  id: string;
  name: string;
  look: Look;
  /** Canvas, step and accent colour, for the swatch in the theme menu. */
  swatch: [string, string, string];
}

export const THEMES: Theme[] = [
  { id: 'paper', name: 'Paper', look: 'plain', swatch: ['#ffffff', '#bbdefb', '#f5a524'] },
  { id: 'graphite', name: 'Graphite', look: 'plain', swatch: ['#1b1e22', '#2c4a63', '#f5a524'] },
  { id: 'blueprint', name: 'Blueprint', look: 'plain', swatch: ['#12407f', '#2a62ab', '#ffd166'] },
  { id: 'rosy', name: 'Rosy', look: 'fun', swatch: ['#ffe3ec', '#ffa9c6', '#e6306f'] },
  { id: 'northsea', name: 'North Sea', look: 'fun', swatch: ['#d5f1f3', '#83d3dc', '#ff7847'] },
  { id: 'lemon', name: 'Lemon', look: 'fun', swatch: ['#fff6bf', '#ffdf3d', '#1f8a4c'] },
  { id: 'nightshift', name: 'Night shift', look: 'fun', swatch: ['#1b1433', '#6a4be0', '#ffcf3f'] },
];

const STORAGE_KEY = 'bpmn2dexpi_theme';

export const themeById = (id: string | null): Theme =>
  THEMES.find((t) => t.id === id) ?? THEMES[0];

export function loadTheme(): Theme {
  try {
    return themeById(localStorage.getItem(STORAGE_KEY));
  } catch {
    return THEMES[0]; // storage disabled
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme.id;
  document.documentElement.dataset.look = theme.look;
  try {
    localStorage.setItem(STORAGE_KEY, theme.id);
  } catch {
    /* storage disabled: the theme lasts for this visit */
  }
}
