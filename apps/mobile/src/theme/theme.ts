// Tokens de docs/arte.md. Unica fuente de colores/medidas: no hardcodear fuera de aqui.
export const theme = {
  colors: {
    bg: '#191919',
    surface: '#242424',
    surface2: '#2E2E2E',
    border: '#3A3A3A',
    primary: '#F6C200',
    onPrimary: '#191919',
    // Texto/icono sobre fondo oscuro. Razón de contraste (WCAG): 6,04:1 sobre bg #191919, 5,34:1 sobre surface #242424 y 4,67:1 sobre surface2 #2E2E2E (AA pide 4,5). El #FF3B30 anterior daba 4,38:1 sobre surface.
    danger: '#FF6459',
    dangerStrong: '#D92D20', // relleno con texto blanco
    success: '#1FA05A',
    successStrong: '#178048',
    text: '#FFFFFF',
    textMuted: '#A6A6A6',
    scrim: 'rgba(0,0,0,0.6)',
  },
  spacing: { '2xs': 4, xs: 8, sm: 12, md: 16, lg: 20, xl: 24, '2xl': 32, '3xl': 40, '4xl': 48 },
  radii: { input: 12, card: 16, sheet: 20, field: 14, pill: 999 },
  size: {
    touchMin: 48,
    ctaHeight: 56,
    screenPadding: 20,
    toggleHeight: 72,
    dot: 12,
    handleWidth: 40,
    handleHeight: 4,
    tabBarMinHeight: 64,
    starInput: 36,
    icon: 20,
    starDisplay: 16,
    searchHeight: 60,
    searchChip: 44,
    switchHeight: 64,
    switchKnob: 48,
    wordmarkWidth: 60,
    wordmarkHeight: 22,
    pulse: 72, // onda del punto de recogida
    sheetRest: 260, // alto de la hoja del inicio en reposo: el mapa se centra sobre el resto
    dotSm: 5, // puntos de "Buscando pedidos"
  },
  // Movimiento (docs/plan-ui-mapa-manda.md): solo transform y opacity, driver nativo.
  motion: {
    press: { scale: 0.97, ms: 90 },
    sheet: { ms: 320, rise: 28 },
    rise: { ms: 280, rise: 16, stagger: 70, staggerMax: 200 },
    ping: { ms: 2000, from: 0.4, opacity: 0.55, still: { scale: 0.8, opacity: 0.25 } },
    dots: { ms: 1200, step: 200, min: 0.25 },
    ease: [0.16, 1, 0.3, 1], // salida suave, bezier(.16,1,.3,1)
    pingEase: [0.2, 0.6, 0.4, 1],
  },
  fonts: {
    regular: 'Poppins_400Regular',
    medium: 'Poppins_500Medium',
    semibold: 'Poppins_600SemiBold',
  },
  typography: {
    title24: { fontFamily: 'Poppins_600SemiBold', fontSize: 24, lineHeight: 32 },
    title20: { fontFamily: 'Poppins_600SemiBold', fontSize: 20, lineHeight: 28 },
    title18: { fontFamily: 'Poppins_600SemiBold', fontSize: 18, lineHeight: 26 },
    body16: { fontFamily: 'Poppins_400Regular', fontSize: 16, lineHeight: 24 },
    body16Medium: { fontFamily: 'Poppins_500Medium', fontSize: 16, lineHeight: 24 },
    body14: { fontFamily: 'Poppins_400Regular', fontSize: 14, lineHeight: 20 },
    body14Medium: { fontFamily: 'Poppins_500Medium', fontSize: 14, lineHeight: 20 },
    amount56: { fontFamily: 'Poppins_600SemiBold', fontSize: 56, lineHeight: 64, fontVariant: ['tabular-nums'] },
    amount40: { fontFamily: 'Poppins_600SemiBold', fontSize: 40, lineHeight: 46, fontVariant: ['tabular-nums'] },
    amount32: { fontFamily: 'Poppins_600SemiBold', fontSize: 32, lineHeight: 40, fontVariant: ['tabular-nums'] },
    amount20: { fontFamily: 'Poppins_600SemiBold', fontSize: 20, lineHeight: 28, fontVariant: ['tabular-nums'] },
  },
} as const;

export type Theme = typeof theme;
export type TypographyVariant = keyof Theme['typography'];
