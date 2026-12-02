import { useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import Desktop from './components/Desktop.jsx'
import LoginPage from './pages/Login.jsx'
import SignUpPage from './pages/Signup.jsx'
import UploadPage from './pages/Upload.jsx'
import FileManager from './pages/FileManager.jsx'
import './App.css'

function App() {
  // Set by the login/signup pages. null means signed out.
  const [user, setUser] = useState(null)

  return (
    <BrowserRouter>
      <Desktop>
        <Routes>
          <Route path="/login" element={<LoginPage setUser={setUser} />} />
          <Route path="/signup" element={<SignUpPage setUser={setUser} />} />
          <Route
            path="/upload"
            element={user ? <UploadPage user={user} /> : <Navigate to="/login" replace />}
          />
          <Route
            path="/files"
            element={user ? <FileManager /> : <Navigate to="/login" replace />}
          />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </Desktop>
    </BrowserRouter>
  )
}

export default App
