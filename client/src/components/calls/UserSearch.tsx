interface UserSearchProps {
  query: string;
  onChange: (value: string) => void;
  isLoading: boolean;
}

function UserSearch({ query, onChange, isLoading }: UserSearchProps) {
  return (
    <div className="relative">
      <label htmlFor="call-user-search" className="sr-only">
        Search registered users by name or mobile number
      </label>
      <input
        id="call-user-search"
        type="search"
        value={query}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search by name or mobile number…"
        className="w-full rounded-xl border border-stone-300 bg-stone-50 py-2.5 pl-4 pr-10 text-sm text-slate-900 placeholder:text-slate-400"
      />
      {isLoading && (
        <span
          aria-hidden="true"
          className="absolute inset-y-0 right-3 flex items-center text-xs text-slate-400"
        >
          …
        </span>
      )}
    </div>
  );
}

export default UserSearch;
