import { useMemo, useState, useEffect } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  SkipForward,
  FlaskConical,
  ArrowRight,
  CheckCircle2,
  Info,
} from 'lucide-react';
import type { Concept } from '../core/project';
import { questionLabel } from '../core/presentation';
import { simulateSingleflight, simulateRetry, simulateTTL } from '../core/experiments';

function Range({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (n: number) => void;
}) {
  return (
    <label className="range-field">
      <span>
        {label}
        <strong>
          {value}
          <small>{unit}</small>
        </strong>
      </span>
      <input
        aria-label={label}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="range-bounds">
        <small>
          {min}
          {unit}
        </small>
        <small>
          {max}
          {unit}
        </small>
      </span>
    </label>
  );
}
export function ExperimentLab({
  concept,
  onQuiz,
}: {
  concept: Concept;
  onQuiz: (questionId: string, correct: boolean) => void;
}) {
  const [concurrency, setConcurrency] = useState(12);
  const [duration, setDuration] = useState(120);
  const [single, setSingle] = useState(true);
  const [attempts, setAttempts] = useState(3);
  const [timeout, setTimeoutMs] = useState(200);
  const [latency, setLatency] = useState(450);
  const [idempotent, setIdempotent] = useState(false);
  const [keys, setKeys] = useState(200);
  const [jitter, setJitter] = useState(10);
  const [seed, setSeed] = useState(42);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const simulation = useMemo(
    () =>
      concept.experiment === 'retry'
        ? simulateRetry({ attempts, timeout, latency, idempotent })
        : concept.experiment === 'ttl'
          ? simulateTTL({ keys, jitter, seed })
          : simulateSingleflight({ concurrency, duration, enabled: single }),
    [
      concept.experiment,
      attempts,
      timeout,
      latency,
      idempotent,
      keys,
      jitter,
      seed,
      concurrency,
      duration,
      single,
    ],
  );
  const current = Math.min(frame, simulation.frames.length - 1);
  useEffect(() => {
    if (!playing || current >= simulation.frames.length - 1) return;
    const timer = setInterval(
      () =>
        setFrame((f) => {
          if (f + 1 >= simulation.frames.length) return f;
          return f + 1;
        }),
      850,
    );
    return () => clearInterval(timer);
  }, [playing, simulation.frames.length, current]);
  const finished = current === simulation.frames.length - 1;
  const resetView = () => {
    setFrame(0);
    setPlaying(false);
  };
  const update = (setter: (n: number) => void) => (value: number) => {
    setter(value);
    resetView();
  };
  const reset = () => {
    setConcurrency(12);
    setDuration(120);
    setSingle(true);
    setAttempts(3);
    setTimeoutMs(200);
    setLatency(450);
    setIdempotent(false);
    setKeys(200);
    setJitter(10);
    setSeed(42);
    resetView();
  };
  if (!concept.experiment)
    return (
      <section className="content-card">
        <FlaskConical />
        <h2>这个知识点暂未配置实验</h2>
        <p>可以继续阅读讲解和完成自测；作者可选择现有实验类型。</p>
        <Quiz concept={concept} onQuiz={onQuiz} />
      </section>
    );
  return (
    <>
      <section className="lab-panel">
        <div className="panel-heading">
          <div>
            <span className="kicker">LEARN BY CHANGING</span>
            <h2>改变一个条件，观察结果</h2>
          </div>
          <span className="tag">
            <FlaskConical size={13} />
            可重复实验
          </span>
        </div>
        <div className="lab-layout">
          <div className="lab-controls">
            <h3>实验条件</h3>
            {concept.experiment === 'singleflight' && (
              <>
                <Range
                  label="并发请求"
                  value={concurrency}
                  min={1}
                  max={60}
                  unit="个"
                  onChange={update(setConcurrency)}
                />
                <Range
                  label="数据库读取耗时"
                  value={duration}
                  min={20}
                  max={500}
                  step={10}
                  unit="ms"
                  onChange={update(setDuration)}
                />
                <label className="switch-row">
                  <span>
                    合并同一个 Key 的重建<small>共享在途 Promise</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={single}
                    onChange={(e) => {
                      setSingle(e.target.checked);
                      resetView();
                    }}
                  />
                </label>
              </>
            )}
            {concept.experiment === 'retry' && (
              <>
                <Range
                  label="最多尝试次数"
                  value={attempts}
                  min={1}
                  max={5}
                  unit="次"
                  onChange={update(setAttempts)}
                />
                <Range
                  label="客户端超时"
                  value={timeout}
                  min={50}
                  max={1000}
                  step={50}
                  unit="ms"
                  onChange={update(setTimeoutMs)}
                />
                <Range
                  label="响应延迟"
                  value={latency}
                  min={50}
                  max={1500}
                  step={50}
                  unit="ms"
                  onChange={update(setLatency)}
                />
                <label className="switch-row">
                  <span>
                    服务端持久化幂等<small>同一操作复用同一个键</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={idempotent}
                    onChange={(e) => {
                      setIdempotent(e.target.checked);
                      resetView();
                    }}
                  />
                </label>
              </>
            )}
            {concept.experiment === 'ttl' && (
              <>
                <Range
                  label="缓存 Key 数量"
                  value={keys}
                  min={50}
                  max={1000}
                  step={50}
                  unit="个"
                  onChange={update(setKeys)}
                />
                <Range
                  label="TTL 抖动上限"
                  value={jitter}
                  min={0}
                  max={30}
                  unit="秒"
                  onChange={update(setJitter)}
                />
                <label className="seed-field">
                  随机种子
                  <input
                    aria-label="随机种子"
                    type="number"
                    min={1}
                    max={2147483646}
                    value={seed}
                    onChange={(e) =>
                      update(setSeed)(
                        Math.min(2147483646, Math.max(1, Number(e.target.value) || 1)),
                      )
                    }
                  />
                </label>
              </>
            )}
            <button className="subtle-button" onClick={reset}>
              <RotateCcw size={15} />
              恢复默认条件
            </button>
          </div>
          <div className="lab-stage">
            <div className="stage-caption">
              <span className="status-dot" />
              示意模型 · {concept.experiment === 'ttl' ? '按秒分桶' : '确定性时间线'}
              <span>参数变化立即重算</span>
            </div>
            {concept.experiment === 'ttl' ? (
              <div className="histogram" role="img" aria-label="不同秒桶的 Key 到期数量分布">
                {simulation.frames.map((f, i) => (
                  <button
                    key={i}
                    className={i === current ? 'active' : ''}
                    style={{
                      height: `${Math.max(3, (f.database / Math.max(...simulation.frames.map((x) => x.database))) * 100)}%`,
                    }}
                    onClick={() => {
                      setFrame(i);
                      setPlaying(false);
                    }}
                    title={f.label}
                    aria-label={f.label}
                  >
                    <span>{f.database || ''}</span>
                  </button>
                ))}
                <div className="chart-axis">
                  <span>60 s</span>
                  <span>75 s</span>
                  <span>90 s</span>
                </div>
              </div>
            ) : (
              <div className="flow-demo">
                <div className="request-dots" aria-label="请求批次">
                  {Array.from(
                    {
                      length: concept.experiment === 'retry' ? attempts : Math.min(24, concurrency),
                    },
                    (_, i) => (
                      <i key={i} className={current > 0 ? 'active' : ''} />
                    ),
                  )}
                </div>
                <ArrowRight className="flow-arrow" size={27} />
                <div className="flow-box">
                  <span>{concept.experiment === 'retry' ? '请求策略' : '在途任务'}</span>
                  <strong>
                    {concept.experiment === 'retry'
                      ? idempotent
                        ? '幂等去重'
                        : '直接重试'
                      : single
                        ? '合并重建'
                        : '分别重建'}
                  </strong>
                  <small>{simulation.frames[current].state}</small>
                </div>
                <ArrowRight className="flow-arrow" size={27} />
                <div className="database-shape">
                  <span>副作用 / 查询</span>
                  <strong>{simulation.frames[current].database}</strong>
                  <small>次</small>
                </div>
              </div>
            )}
            <div className="playback">
              <button
                className="play-button"
                aria-label={playing && !finished ? '暂停实验' : '播放实验'}
                onClick={() => {
                  if (finished) setFrame(0);
                  setPlaying((p) => !p || finished);
                }}
              >
                {playing && !finished ? <Pause size={17} /> : <Play size={17} />}
              </button>
              <button
                className="icon-button"
                aria-label="单步实验"
                disabled={finished}
                onClick={() => {
                  setPlaying(false);
                  setFrame((f) => Math.min(f + 1, simulation.frames.length - 1));
                }}
              >
                <SkipForward size={18} />
              </button>
              <button className="icon-button" aria-label="重置时间线" onClick={resetView}>
                <RotateCcw size={17} />
              </button>
              <input
                aria-label="实验进度"
                type="range"
                min={0}
                max={simulation.frames.length - 1}
                value={current}
                onChange={(e) => {
                  setPlaying(false);
                  setFrame(Number(e.target.value));
                }}
              />
              <span>
                {current + 1}/{simulation.frames.length}
              </span>
            </div>
            <p className="frame-description" aria-live="polite">
              <span>
                {simulation.frames[current].time}
                {concept.experiment === 'ttl' ? ' s' : ' ms'}
              </span>
              {simulation.frames[current].label}
            </p>
          </div>
        </div>
        <div className="lab-metrics">
          {simulation.metrics.map((m) => (
            <div key={m.label}>
              <span>{m.label}</span>
              <strong>
                {m.value}
                <small>{m.unit}</small>
              </strong>
            </div>
          ))}
        </div>
        <div className="experiment-conclusion">
          <CheckCircle2 size={19} />
          <p>{simulation.summary}</p>
        </div>
        <details className="model-details">
          <summary>
            <Info size={15} />
            这个模型做了哪些简化？
          </summary>
          <ul>
            {simulation.assumptions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </details>
      </section>
      <Quiz concept={concept} onQuiz={onQuiz} />
    </>
  );
}
function Quiz({
  concept,
  onQuiz,
}: {
  concept: Concept;
  onQuiz: (id: string, correct: boolean) => void;
}) {
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  return (
    <section className="quiz-section">
      <div>
        <span className="kicker">CHECK YOUR UNDERSTANDING</span>
        <h2>
          {concept.questions.every((q) => q.kind === 'transfer')
            ? '换一个场景，你还会判断吗？'
            : '检查理解，再尝试迁移'}
        </h2>
        <p>理解题检验当前机制，迁移题要求改变条件后再判断。</p>
      </div>
      {concept.questions.map((q) => (
        <fieldset className="quiz-card" key={q.id}>
          <legend>
            {questionLabel(q.kind)}：{q.prompt}
          </legend>
          <div className="quiz-options">
            {q.options.map((option, i) => (
              <label
                key={i}
                className={`${answers[q.id] === i ? 'chosen' : ''} ${checked[q.id] && i === q.answer ? 'correct' : ''}`}
              >
                <input
                  name={q.id}
                  type="radio"
                  checked={answers[q.id] === i}
                  onChange={() => {
                    setAnswers((a) => ({ ...a, [q.id]: i }));
                    setChecked((c) => ({ ...c, [q.id]: false }));
                  }}
                />
                <span className="option-letter">{String.fromCharCode(65 + i)}</span>
                <span>{option}</span>
              </label>
            ))}
          </div>
          <button
            className="primary-button"
            disabled={answers[q.id] === undefined}
            onClick={() => {
              setChecked((c) => ({ ...c, [q.id]: true }));
              onQuiz(q.id, answers[q.id] === q.answer);
            }}
          >
            检查理解
            <ArrowRight size={16} />
          </button>
          {checked[q.id] && (
            <div
              className={`quiz-feedback ${answers[q.id] === q.answer ? 'success' : ''}`}
              role="status"
            >
              <strong>{answers[q.id] === q.answer ? '判断正确' : '再想一步'}</strong>
              <p>{q.explanation}</p>
            </div>
          )}
        </fieldset>
      ))}
    </section>
  );
}
