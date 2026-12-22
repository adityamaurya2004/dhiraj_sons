import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        portal: {
          primary: "#1A54EB",
          primaryHover: "#1546C7",
          lightBlue: "#E1EFFF",
          darkText: "#071C26",
          workspace: "#F5F8FC",
          border: "#DCE5F0",
          muted: "#546B7A",
        },
      },
      fontFamily: {
        sans: ["DM Sans", "Lato", "Segoe UI", "sans-serif"],
        devanagari: ["Noto Sans Devanagari", "Nirmala UI", "sans-serif"],
        gujarati: ["Noto Sans Gujarati", "Nirmala UI", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
