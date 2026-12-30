// Outside the demo build, the CP22A globe preview resolves here (vite.config.ts), so neither its code nor
// the globe's geographic assets are emitted into production builds before CP22B.
export default function MyWorldPreview() {
  return null;
}
