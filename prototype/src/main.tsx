import '@xyflow/react/dist/style.css';
import './board/board.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { runBench } from './bench/runBench.tsx';

const root = createRoot(document.getElementById('root')!);
const params = new URLSearchParams(location.search);

if (params.has('bench')) {
  runBench(root, params);
} else {
  root.render(<App />);
}
