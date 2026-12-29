interface OutgoingCallScreenProps {
  calleeName: string;
  statusText: string;
  onCancel: () => void;
}

function OutgoingCallScreen({
  calleeName,
  statusText,
  onCancel,
}: OutgoingCallScreenProps) {
  return (
    <section
      aria-live="polite"
      className="rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm"
    >
      <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
        Outgoing call
      </p>
      <h2 className="mt-2 text-2xl font-semibold text-slate-900">
        {calleeName}
      </h2>
      <p className="mt-1.5 text-sm text-slate-600">{statusText}</p>

      <div className="mt-7 flex justify-center">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-xl bg-red-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-red-700"
        >
          Cancel call
        </button>
      </div>
    </section>
  );
}

export default OutgoingCallScreen;
