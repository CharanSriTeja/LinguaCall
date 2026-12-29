import type { DirectoryUser } from "../../types/call";
import CallButton from "./CallButton";

interface UserListProps {
  users: DirectoryUser[];
  isLoading: boolean;
  callDisabled: boolean;
  onCall: (user: DirectoryUser) => void;
}

function UserList({ users, isLoading, callDisabled, onCall }: UserListProps) {
  if (isLoading && users.length === 0) {
    return (
      <p className="rounded-2xl border border-stone-200 bg-white px-5 py-8 text-center text-sm text-slate-500">
        Loading users…
      </p>
    );
  }

  if (users.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-stone-300 px-5 py-8 text-center text-sm text-slate-500">
        No matching registered users found.
      </p>
    );
  }

  return (
    <ul className="space-y-2.5">
      {users.map((user) => (
        <li
          key={user.id}
          className="flex items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white px-4 py-3.5 shadow-sm"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                aria-label={user.is_online ? "Online" : "Offline"}
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                  user.is_online ? "bg-teal-600" : "bg-stone-300"
                }`}
              />
              <p className="truncate text-sm font-semibold text-slate-900">
                {user.name}
              </p>
            </div>
            <p className="mt-0.5 truncate pl-4 text-xs text-slate-500">
              {user.mobile_number} · {user.preferred_language}
            </p>
          </div>

          <CallButton user={user} disabled={callDisabled} onCall={onCall} />
        </li>
      ))}
    </ul>
  );
}

export default UserList;
