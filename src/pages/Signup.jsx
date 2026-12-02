import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';

function SignUpPage({ setUser }) {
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
            const response = await fetch('/api/signup', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password }),
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
                setError(data.error || 'Sign up failed');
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
            <h1>Sign up</h1>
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
                        minLength={8}
                        maxLength={128}
                        required
                    />
                </label>
                {error && <p role="alert">{error}</p>}
                <button type="submit" disabled={submitting}>Create account</button>
            </form>
            <p>Already have an account? <Link to="/login">Log in</Link></p>
        </main>
    );
}

export default SignUpPage;
