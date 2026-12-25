import react from "@vitejs/plugin-react";
export default { root: import.meta.dirname, plugins: [react()], server: { port: 4791, strictPort: true, fs: { allow: [".."] } } };
