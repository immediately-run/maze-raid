import type { Session, SessionUi } from '../net/session.ts';

interface Props {
  session: Session;
  ui: SessionUi;
  onLeave: () => void;
}

export default function Results({ session, ui, onLeave }: Props) {
  const [ours, bots] = ui.score;
  const people = ui.roster
    .filter((r) => r.human)
    .map((r) => ({ ...r, stats: ui.results.find((s) => s.id === r.id)?.stats ?? { captures: 0, tags: 0, returns: 0 } }))
    .sort((a, b) => b.stats.captures - a.stats.captures || b.stats.tags - a.stats.tags);

  return (
    <main className="page results">
      <header>
        <h1>{ours > bots ? <span className="grad-text">You won.</span> : ours < bots ? 'The bots won.' : 'A draw.'}</h1>
        <p className="score" aria-label={`Your team ${ours}, the bots ${bots}`}>
          <b>{ours}</b>
          <i>{bots}</i>
        </p>
      </header>
      <table>
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col">Flags</th>
            <th scope="col">Tags</th>
            <th scope="col">Returns</th>
          </tr>
        </thead>
        <tbody>
          {people.map((p) => (
            <tr key={p.id} className={p.id === ui.me ? 'mine' : ''}>
              <th scope="row">{p.name}</th>
              <td>{p.stats.captures}</td>
              <td>{p.stats.tags}</td>
              <td>{p.stats.returns}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <footer>
        {ui.isHost ? (
          <>
            <button type="button" className="btn btn-primary" onClick={session.start}>
              Play again
            </button>
            <button type="button" className="btn btn-ghost" onClick={session.toLobby}>
              Back to the lobby
            </button>
          </>
        ) : (
          <p className="waiting" role="status">
            Waiting for the host to start the next match.
          </p>
        )}
        <button type="button" className="link" onClick={onLeave}>
          Leave
        </button>
      </footer>
    </main>
  );
}
