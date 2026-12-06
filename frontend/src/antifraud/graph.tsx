import { useCallback, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api";
import { Notice, PageTitle, Pagination, useQuery } from "../ui";
import { amountLabel, antifraudPath, isoDate, readFields, timeLabel } from "./types";

type NodeType = "USER" | "BANK_ACCOUNT" | "DEVICE" | "IP_ADDRESS";
type EdgeType = "OWNS" | "USES_DEVICE" | "LOGGED_IN_FROM" | "USED_FROM" | "ATTEMPTED_TRANSFER_TO";
type GraphNode = {
  id: string;
  type: NodeType;
  label: string;
  properties: Record<string, string | number>;
};
type GraphEdge = {
  id: string;
  type: EdgeType;
  source: string;
  target: string;
  properties: Record<string, string | number | null>;
};
type Graph = { nodes: GraphNode[]; edges: GraphEdge[]; truncated: boolean };

const nodeLabels: Record<NodeType, string> = {
  USER: "Клиент", BANK_ACCOUNT: "Счёт", DEVICE: "Устройство", IP_ADDRESS: "IP-адрес",
};
const nodePrefixes: Record<NodeType, string> = {
  USER: "Кл.", BANK_ACCOUNT: "Счёт", DEVICE: "Устр.", IP_ADDRESS: "IP",
};
const edgeLabels: Record<EdgeType, string> = {
  OWNS: "Владеет счётом",
  USES_DEVICE: "Использует устройство",
  LOGGED_IN_FROM: "Вход с IP",
  USED_FROM: "Устройство с IP",
  ATTEMPTED_TRANSFER_TO: "Попытка перевода",
};
const propertyLabels: Record<string, string> = {
  userId: "ID клиента", ownerId: "ID владельца", accountId: "Номер счёта", deviceId: "ID устройства",
  ipAddress: "IP-адрес", transferId: "Номер перевода", amount: "Сумма", occurredAt: "Время",
  riskScore: "Баллы риска", automaticDecision: "Автоматическое решение",
  firstSeenAt: "Первое событие", lastSeenAt: "Последнее событие", useCount: "События",
};
const automaticDecisions: Record<string, string> = {
  APPROVED: "Одобрено", REJECTED: "Отклонено", REVIEW_REQUIRED: "Ручная проверка",
};

function propertyValue(key: string, value: string | number | null) {
  if (value === null) return "—";
  if (key === "amount") return amountLabel(String(value));
  if (key.endsWith("At")) return timeLabel(String(value));
  if (key === "automaticDecision") return automaticDecisions[String(value)] ?? value;
  return value;
}

function diagramLabel(node: GraphNode) {
  const id = node.id.slice(node.id.indexOf(":") + 1);
  const short = id.length > 12 ? id.slice(0, 4) + "…" + id.slice(-4) : id;
  return nodePrefixes[node.type] + " " + short;
}

function dateInput(value: string) {
  const iso = isoDate(value);
  if (!iso) return "";
  const date = new Date(iso);
  return new Date(date.valueOf() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function GraphExplorer() {
  const [search, setSearch] = useSearchParams();
  const query = search.toString();
  const result = useQuery(useCallback(
    (signal) => query ? api<Graph>(antifraudPath + "/graph?" + query, { signal }) : Promise.resolve(null),
    [query],
  ));
  return (
    <>
      <PageTitle title="Граф связей" />
      <GraphFilters key={query} query={search} onSearch={setSearch} />
      {query && result.loading && <p className="muted" role="status">Загрузка графа…</p>}
      {result.error && <Notice variant="error"><div className="action-row">
        {result.error.message}<button className="button button-secondary" onClick={result.reload}>Повторить</button>
      </div></Notice>}
      {result.data && !result.loading && !result.error && <GraphView key={query} graph={result.data} />}
    </>
  );
}

function GraphFilters({ query, onSearch }: { query: URLSearchParams; onSearch: (params: Record<string, string>) => void }) {
  const [rootChoice, setRootChoice] = useState(query.has("rootType") ? "vertex" : "check");
  const [formError, setFormError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = readFields(event.currentTarget);
    if (!fields) {
      setFormError("Проверь даты периода.");
      return;
    }
    if (Boolean(fields.from) !== Boolean(fields.to)) {
      setFormError("Укажи начало и конец периода вместе.");
      return;
    }
    if (fields.from && fields.to && (fields.from >= fields.to ||
      Date.parse(fields.to) - Date.parse(fields.from) > 31 * 86_400_000)) {
      setFormError("Начало должно быть раньше конца, период — до 31 суток.");
      return;
    }
    setFormError("");
    onSearch(Object.fromEntries(Object.entries(fields).filter(([, value]) => value)));
  }

  return (
    <form className="panel form-grid" onSubmit={submit}>
      <label className="field">Начальная точка
        <select value={rootChoice} onChange={(event) => setRootChoice(event.target.value)}>
          <option value="check">По номеру проверки</option>
          <option value="vertex">По клиенту, счёту, устройству или IP</option>
        </select>
      </label>
      {rootChoice === "check" ? (
        <label className="field">№ проверки<input name="checkId" type="number" min={1} max={2147483647}
          defaultValue={query.get("checkId") ?? ""} required /></label>
      ) : (
        <>
          <label className="field">Тип вершины
            <select name="rootType" defaultValue={query.get("rootType") ?? "USER"}>
              {Object.entries(nodeLabels).map(([type, label]) => <option value={type} key={type}>{label}</option>)}
            </select>
          </label>
          <label className="field">Идентификатор<input name="rootId" defaultValue={query.get("rootId") ?? ""} required /></label>
        </>
      )}
      <label className="field">Глубина поиска
        <input type="number" min={1} max={4} name="depth" defaultValue={query.get("depth") ?? 2} />
      </label>
      <label className="field">Лимит вершин
        <input type="number" min={1} max={500} name="limit" defaultValue={query.get("limit") ?? 100} />
      </label>
      <label className="field">Начало периода<input type="datetime-local" name="from" defaultValue={dateInput(query.get("from") ?? "")} /></label>
      <label className="field">Конец периода<input type="datetime-local" name="to" defaultValue={dateInput(query.get("to") ?? "")} /></label>
      <div className="form-actions"><button className="button button-primary">Построить граф</button></div>
      {formError && <Notice variant="error">{formError}</Notice>}
    </form>
  );
}

const visibleLimit = 22;
const edgePageSize = 20;

function GraphView({ graph }: { graph: Graph }) {
  const [selection, setSelection] = useState("");
  const [offset, setOffset] = useState(0);
  const nodes = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph.nodes]);
  const focus = nodes.get(selection);
  const edges = focus ? graph.edges.filter((edge) => edge.source === focus.id || edge.target === focus.id) : graph.edges;
  let visibleNodes = graph.nodes.slice(0, visibleLimit);
  if (focus) {
    const adjacent = new Set([focus.id]);
    for (const edge of edges) {
      adjacent.add(edge.source);
      adjacent.add(edge.target);
    }
    visibleNodes = [...adjacent].slice(0, visibleLimit).map((id) => nodes.get(id)!).filter(Boolean);
  }

  function select(id: string) {
    setSelection(id);
    setOffset(0);
  }

  if (!graph.nodes.length) return <Notice variant="empty">В выбранном периоде связей и вершин нет.</Notice>;
  return (
    <>
      <section className="panel stack">
        <div className="toolbar">
          <h2>Вершины и связи</h2>
          <label className="field fraud-vertex-select">Фокус
            <select value={selection} onChange={(event) => select(event.target.value)}>
              <option value="">Весь граф</option>
              {graph.nodes.map((node) => (
                <option key={node.id} value={node.id}>{nodeLabels[node.type]} · {node.label}</option>
              ))}
            </select>
          </label>
        </div>
        <p className="muted">{graph.nodes.length} вершин · {graph.edges.length} связей
          {graph.truncated && " · Достигнут лимит ответа"}
        </p>
        <GraphDiagram nodes={visibleNodes} edges={edges} selection={selection} onSelect={select} />
        {(focus ? edges.some((edge) => !visibleNodes.some((node) => node.id === edge.source)
          || !visibleNodes.some((node) => node.id === edge.target)) : graph.nodes.length > visibleLimit)
          && <p className="muted">На схеме показано до {visibleLimit} вершин. Связи доступны в таблице ниже.</p>}
        {focus && (
          <section className="stack">
            <h3>{focus.label}</h3>
            <dl className="detail-list">
              <div><dt>Тип</dt><dd>{nodeLabels[focus.type]}</dd></div>
              {Object.entries(focus.properties).map(([key, value]) => (
                <div key={key}><dt>{propertyLabels[key] ?? key}</dt><dd className="fraud-identifier">{value}</dd></div>
              ))}
            </dl>
          </section>
        )}
      </section>
      <section className="panel stack">
        <h2>{focus ? "Связи выбранной вершины" : "Связи графа"}</h2>
        {edges.length === 0 ? <Notice variant="empty">В выбранной выборке связей нет.</Notice> : (
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Откуда</th><th>Связь</th><th>Куда</th><th>Сведения</th></tr></thead>
              <tbody>{edges.slice(offset, offset + edgePageSize).map((edge) => (
                <tr key={edge.id}>
                  <td><button className="fraud-text-button" onClick={() => select(edge.source)}>{nodes.get(edge.source)?.label ?? edge.source}</button></td>
                  <td>{edgeLabels[edge.type]}</td>
                  <td><button className="fraud-text-button" onClick={() => select(edge.target)}>{nodes.get(edge.target)?.label ?? edge.target}</button></td>
                  <td>
                    <details>
                      <summary>Свойства</summary>
                      <dl className="detail-list">{Object.entries(edge.properties).map(([key, value]) => (
                        <div key={key}><dt>{propertyLabels[key] ?? key}</dt><dd className="fraud-identifier">{propertyValue(key, value)}</dd></div>
                      ))}</dl>
                    </details>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <Pagination limit={edgePageSize} offset={offset} hasMore={offset + edgePageSize < edges.length} onOffsetChange={setOffset} />
      </section>
    </>
  );
}

function GraphDiagram({ nodes, edges, selection, onSelect }: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  selection: string;
  onSelect: (id: string) => void;
}) {
  const width = 780;
  const height = 340;
  const centreX = width / 2;
  const centreY = height / 2;
  const outer = selection ? nodes.length - 1 : nodes.length;
  const points = new Map(nodes.map((node, index) => {
    const arc = 2 * Math.PI * (selection ? index - 1 : index) / Math.max(outer, 1) - Math.PI / 2;
    const x = node.id === selection ? centreX : centreX + 301 * Math.cos(arc);
    const y = node.id === selection ? centreY : centreY + 126 * Math.sin(arc);
    return [node.id, { x, y }];
  }));
  const visibleEdges = edges.filter(({ source, target }) => points.has(source) && points.has(target));
  const drawn = new Set<string>();

  return (
    <div className="fraud-graph-scroll">
      <svg className="fraud-graph" viewBox={"0 0 " + width + " " + height} aria-label="Схема связей между объектами">
        <defs>
          <marker id="fraud-edge-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className="fraud-arrow" />
          </marker>
        </defs>
        {visibleEdges.map(({ id, type, source, target }) => {
          const pair = source + "\u0000" + target;
          if (drawn.has(pair)) return null;
          drawn.add(pair);
          const start = points.get(source)!;
          const end = points.get(target)!;
          const distance = Math.hypot(end.x - start.x, end.y - start.y);
          if (distance < 28) return null;
          const unitX = (end.x - start.x) / distance;
          const unitY = (end.y - start.y) / distance;
          return (
            <line key={id} x1={start.x + unitX * 13} y1={start.y + unitY * 13}
              x2={end.x - unitX * 16} y2={end.y - unitY * 16}
              data-kind={type} markerEnd="url(#fraud-edge-arrow)" />
          );
        })}
        {nodes.map((node) => {
          const point = points.get(node.id)!;
          return (
            <g key={node.id} role="button" tabIndex={0} aria-label={nodeLabels[node.type] + " " + node.label}
              aria-pressed={node.id === selection} data-kind={node.type}
              onClick={() => onSelect(node.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(node.id);
                }
              }}>
              <title>{node.label}</title><circle cx={point.x} cy={point.y} r={13} />
              <text x={point.x} y={point.y + 28} textAnchor="middle">{diagramLabel(node)}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
