import type { ReactNode } from 'react';
import { X, ArrowUpRight, Check, Circle } from 'lucide-react';
export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="modal"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
          if (e.key === 'Tab') {
            const controls = [
              ...e.currentTarget.querySelectorAll<HTMLElement>(
                'button:not(:disabled),input,select,textarea,a[href]',
              ),
            ];
            const first = controls[0],
              last = controls.at(-1);
            if (e.shiftKey && document.activeElement === first) {
              e.preventDefault();
              last?.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first?.focus();
            }
          }
        }}
        ref={(el) => {
          if (el && !el.contains(document.activeElement))
            el.querySelector<HTMLElement>('button')?.focus();
        }}
      >
        <div className="modal-header">
          <h2>{title}</h2>
          <button autoFocus className="icon-button" aria-label="关闭窗口" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="empty-state">
      <Circle size={30} />
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}
export function Kicker({ children }: { children: ReactNode }) {
  return <div className="kicker">{children}</div>;
}
export function Done({ done }: { done: boolean }) {
  return done ? <Check size={16} /> : <ArrowUpRight size={16} />;
}
