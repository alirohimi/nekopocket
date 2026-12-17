import { createRoot } from 'react-dom/client';
import '../theme.css';
import './report-demo.css';
import { PublicReportDemo } from './PublicReportDemo';

createRoot(document.getElementById('root')!).render(<PublicReportDemo />);
