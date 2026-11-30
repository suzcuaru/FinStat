import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

const config: Config = {
    darkMode: "class",
    content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./node_modules/keep-react/**/*.{js,jsx,ts,tsx}",
  ],
  theme: {
        extend: {
                colors: {
                        background: 'hsl(var(--background))',
                        foreground: 'hsl(var(--foreground))',
                        card: {
                                DEFAULT: 'hsl(var(--card))',
                                foreground: 'hsl(var(--card-foreground))'
                        },
                        popover: {
                                DEFAULT: 'hsl(var(--popover))',
                                foreground: 'hsl(var(--popover-foreground))'
                        },
                        primary: {
                                DEFAULT: 'hsl(var(--primary))',
                                foreground: 'hsl(var(--primary-foreground))',
                                25: '#f2f5ff',
                                50: '#e8edff',
                                100: '#aebfff',
                                200: '#94abff',
                                300: '#6f8eff',
                                400: '#4a72ff',
                                500: '#1b4dff',
                                600: '#0f3cd9',
                                700: '#042bb2',
                                800: '#042185',
                                900: '#00114a',
                        },
                        secondary: {
                                DEFAULT: 'hsl(var(--secondary))',
                                foreground: 'hsl(var(--secondary-foreground))'
                        },
                        muted: {
                                DEFAULT: 'hsl(var(--muted))',
                                foreground: 'hsl(var(--muted-foreground))'
                        },
                        accent: {
                                DEFAULT: 'hsl(var(--accent))',
                                foreground: 'hsl(var(--accent-foreground))'
                        },
                        destructive: {
                                DEFAULT: 'hsl(var(--destructive))',
                                foreground: 'hsl(var(--destructive-foreground))'
                        },
                        border: 'hsl(var(--border))',
                        input: 'hsl(var(--input))',
                        ring: 'hsl(var(--ring))',
                        chart: {
                                '1': 'hsl(var(--chart-1))',
                                '2': 'hsl(var(--chart-2))',
                                '3': 'hsl(var(--chart-3))',
                                '4': 'hsl(var(--chart-4))',
                                '5': 'hsl(var(--chart-5))'
                        },
                        // Keep Design metal palette
                        metal: {
                                25: '#f9fafb',
                                50: '#f0f3f9',
                                100: '#e9eff6',
                                200: '#d7dfe9',
                                300: '#afbaca',
                                400: '#8897ae',
                                500: '#5e718d',
                                600: '#455468',
                                700: '#3d4a5c',
                                800: '#2d3643',
                                900: '#1c222b',
                        },
                        // Keep Design success palette
                        success: {
                                25: '#eafef5',
                                50: '#d7f8e9',
                                100: '#8fe7b8',
                                200: '#48d28e',
                                300: '#2fd181',
                                400: '#1db469',
                                500: '#11a75c',
                                600: '#0a9952',
                                700: '#048746',
                                800: '#046a37',
                                900: '#02542b',
                        },
                        // Keep Design error palette
                        error: {
                                25: '#fff5f4',
                                50: '#ffdcda',
                                100: '#ffc5c1',
                                200: '#ffa19b',
                                300: '#ff7a72',
                                400: '#ff574d',
                                500: '#ff3838',
                                600: '#e92215',
                                700: '#d21a0e',
                                800: '#be170c',
                                900: '#ab0a00',
                        },
                        // Keep Design warning palette
                        warning: {
                                25: '#fff9df',
                                50: '#fff2c4',
                                100: '#ffe99d',
                                200: '#f7dc7c',
                                300: '#f8d34f',
                                400: '#f5c61e',
                                500: '#e9b90b',
                                600: '#d8a800',
                                700: '#b18a00',
                                800: '#896b00',
                                900: '#624d00',
                        },
                },
                borderRadius: {
                        lg: 'var(--radius)',
                        md: 'calc(var(--radius) - 2px)',
                        sm: 'calc(var(--radius) - 4px)'
                },
                fontSize: {
                        'body-4': ['0.875rem', { lineHeight: '1.375rem', letterSpacing: '-0.2px' }],
                        'body-5': ['0.75rem', { lineHeight: '1.375rem', letterSpacing: '-0.2px' }],
                },
                boxShadow: {
                        small: '0px 1px 2px rgba(45, 54, 67, 0.05)',
                        default: '0px 2px 4px rgba(45, 54, 67, 0.08), 0px 1px 2px rgba(45, 54, 67, 0.04)',
                        medium: '0px 4px 8px -2px rgba(45, 54, 67, 0.08), 0px 2px 4px -2px rgba(45, 54, 67, 0.06)',
                },
        }
  },
  plugins: [tailwindcssAnimate],
};
export default config;
