import type { DirectoryUser } from "../../types/call";

interface CallButtonProps {
  user: DirectoryUser;
  disabled: boolean;
  onCall: (user: DirectoryUser) => void;
}

function CallButton({ user, disabled, onCall }: CallButtonProps) {
  const isDisabled = disabled || !user.is_online;

  return (
    <button
      type="button"
      onClick={() => onCall(user)}
      disabled={isDisabled}
      aria-label={
        user.is_online
          ? `Call ${user.name}`
          : `${user.name} is offline`
      }
      className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-slate-500"
    >
      <svg
        className="h-3.5 w-3.5"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
      </svg>
      {user.is_online ? "Call" : "Offline"}
    </button>
  );
}

export default CallButton;
