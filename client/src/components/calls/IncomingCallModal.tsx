interface IncomingCallModalProps {
  callerName: string;
  onAccept: () => void;
  onReject: () => void;
}

function IncomingCallModal({
  callerName,
  onAccept,
  onReject,
}: IncomingCallModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="incoming-call-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-sm rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-xl">
        <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
          Incoming voice call
        </p>
        <h2
          id="incoming-call-title"
          className="mt-2 text-2xl font-semibold text-slate-900"
        >
          {callerName}
        </h2>
        <p className="mt-1 text-sm text-slate-500">is calling you…</p>

        <div className="mt-7 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={onReject}
            className="flex-1 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700 hover:bg-red-100"
          >
            Reject
          </button>
          <button
            type="button"
            onClick={onAccept}
            className="flex-1 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800"
          >
            Accept
          </button>
        </div>
      </div>
    </div>
  );
}

export default IncomingCallModal;
