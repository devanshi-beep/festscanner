export function EventSwitcher({ events = [], selectedEventId = '', onChange, className = '' }) {
  if (!events || events.length === 0) return null;

  const active = events.find((e) => e._id === selectedEventId) || events[0];

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      {active && (
        <span
          className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${
            active.status === 'published' || active.status === 'ongoing'
              ? 'bg-[#22C55E]/15 text-[#22C55E]'
              : active.status === 'cancelled'
                ? 'bg-[#EF4444]/15 text-[#EF4444]'
                : 'bg-[#A7A9AE]/15 text-[#A7A9AE]'
          }`}
        >
          {active.status}
        </span>
      )}
      <select
        aria-label="Select managed event"
        value={selectedEventId}
        onChange={(e) => onChange(e.target.value)}
        className="max-w-xs rounded-full border border-[#F4F0E9]/10 bg-[#202328] px-4 py-2 text-xs font-bold text-[#F4F0E9] outline-none focus:border-[#FF7043]"
      >
        {events.map((evt) => (
          <option key={evt._id} value={evt._id}>
            {evt.name}
          </option>
        ))}
      </select>
    </div>
  );
}
