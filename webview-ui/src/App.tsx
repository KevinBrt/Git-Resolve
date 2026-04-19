import { useConflictData } from './hooks/useConflictData';
import { MergeEditorMonaco } from './components/MergeEditorMonaco';
import './App.css';

export default function App() {
  const session = useConflictData();

  if (!session) {
    return <div className="loading">Loading…</div>;
  }

  return <MergeEditorMonaco session={session} />;
}
