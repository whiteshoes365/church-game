import { CONTROL_MODES, type ControlMode } from '../controlMode';

/** 조작 방식 고르기 (대기 화면과 게임 중 조작판에서 같이 쓴다). */
export function ControlModeSelector({ mode, onChange, className }: { mode: ControlMode; onChange: (mode: ControlMode) => void; className?: string }) {
  return (
    <div className={`control-mode ${className ?? ''}`} role="group" aria-label="조작 방식">
      <span className="control-mode-label">조작</span>
      {CONTROL_MODES.map((m) => (
        <button key={m.id} type="button" className={'control-mode-btn' + (m.id === mode ? ' on' : '')} aria-pressed={m.id === mode} onClick={() => onChange(m.id)}>
          {m.label}
        </button>
      ))}
    </div>
  );
}
