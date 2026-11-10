import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { validateProject } from './core/project';
import demo from '../examples/cache-project.ahatrace.json';
import './styles.css';
const demoProject = validateProject(demo);
const element = document.getElementById('ahatrace-data');
let project = demoProject;
let portable = false;
try {
  if (element?.textContent && element.textContent.trim() !== 'null') {
    project = validateProject(JSON.parse(element.textContent));
    portable = true;
  }
} catch (error) {
  document.getElementById('root')!.textContent = `材料无法打开：${(error as Error).message}`;
  throw error;
}
createRoot(document.getElementById('root')!).render(
  <App initialProject={project} demoProject={demoProject} portable={portable} />,
);
