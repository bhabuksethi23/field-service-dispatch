const LABELS = {
  CREATED: 'Created',
  EDITED: 'Edited',
  STATUS_CHANGE: 'Status change',
  ASSIGNED: 'Assigned',
  UNASSIGNED: 'Unassigned',
  PART_USED: 'Part used',
  NOTE: 'Note',
  ARCHIVED: 'Archived',
  RESTORED: 'Restored',
};

export default function Timeline({ events }) {
  if (!events?.length) return <p className="muted">No activity yet.</p>;
  return (
    <ul className="timeline">
      {events.map((e) => (
        <li key={e.id} className={`timeline-item timeline-${e.type}`}>
          <div className="timeline-row">
            <strong>{LABELS[e.type] || e.type}</strong>
            <span className="muted">{new Date(e.createdAt).toLocaleString()}</span>
          </div>
          <div className="timeline-detail">
            {e.type === 'STATUS_CHANGE' && (
              <div className="timeline-transition">{e.oldValue} → {e.newValue}</div>
            )}
            {e.detail && <div>{e.detail}</div>}
            {!e.detail && e.newValue && e.type !== 'STATUS_CHANGE' && <div>{e.newValue}</div>}
            {e.actor && <div className="muted">— {e.actor}</div>}
          </div>
        </li>
      ))}
    </ul>
  );
}
