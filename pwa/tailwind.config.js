export default {
  content: ['./index.html', './src/**/*.{vue,js}'],
  theme: {
    extend: {
      colors: {
        // Identité Camp Bruchési (récupérée sur Canva — orange exact #EB7F3D)
        brand: {
          DEFAULT: '#EB7F3D',
          50: '#FDF4EC',
          100: '#FAE4CE',
          200: '#F4C79C',
          300: '#EFAB6C',
          400: '#ED9450',
          500: '#EB7F3D', // orange de marque
          600: '#D96C2A',
          700: '#B85621',
          800: '#934420',
          900: '#76391E',
        },
        sable: '#F2D9B6', // beige des ailes de la samare
        creme: '#F7EEDD',
      },
      fontFamily: {
        // Gotham (charte) → Montserrat comme substitut web le plus proche
        sans: ['Montserrat', 'system-ui', 'sans-serif'],
        display: ['Montserrat', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
