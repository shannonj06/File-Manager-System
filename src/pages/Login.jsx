import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';

function LoginPage({ setUser }) {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [loggedin, setLoggedIn] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    async function submit(event) {
        event.preventDefault();
        setError('');
        setSubmitting(true);
        try {
            const response = await fetch('/api/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password }),
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
                setError(data.error || 'Log in failed');
                return;
            }
            setUser(data.user);
            setLoggedIn(true);
        } catch {
            setError('Could not reach the server');
        } finally {
            setSubmitting(false);
        }
    }

    if (loggedin) {
        return <Navigate to="/upload" replace />;
    }

    return (
        <main>
            <h1>Log in</h1>
            <form onSubmit={submit}>
                <label>
                    Email
                    <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                    />
                </label>
                <label>
                    Password
                    <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                    />
                </label>
                {error && <p role="alert">{error}</p>}
                <button type="submit" disabled={submitting}>Log in</button>
            </form>
            <p>No account? <Link to="/signup">Sign up</Link></p>
        </main>
    );
}

export default LoginPage;
