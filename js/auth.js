import { db } from './config.js';
import { ui } from './ui.js';

export async function checkSession() {
    const { data: { session } } = await db.auth.getSession();
    if (session) {
        ui.showDashboardView();
        return true;
    }
    ui.showAuthView();
    return false;
}

export function initAuthEvents(loadFilesCallback) {
    const signinForm = document.getElementById('signin-form');
    const registerForm = document.getElementById('register-form');

    signinForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('signin-email').value;
        const password = document.getElementById('signin-password').value;

        ui.showSigninMessage('Signing in...');
        const { error } = await db.auth.signInWithPassword({ email, password });
        if (error) {
            ui.showSigninMessage(error.message, true);
        } else {
            ui.showSigninMessage('');
            ui.showDashboardView();
            loadFilesCallback();
        }
    });

    registerForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('register-email').value;
        const password = document.getElementById('register-password').value;
        const confirm = document.getElementById('register-confirm').value;

        if (password !== confirm) {
            ui.showRegisterMessage('Passwords do not match.', true);
            return;
        }

        ui.showRegisterMessage('Creating account...');
        const { data, error } = await db.auth.signUp({ email, password });
        if (error) {
            ui.showRegisterMessage(error.message, true);
        } else if (data.session) {
            ui.showRegisterMessage('');
            ui.showDashboardView();
            loadFilesCallback();
        } else {
            ui.showRegisterMessage('Account created. Check your email to confirm, then sign in.');
            registerForm.reset();
        }
    });

    document.getElementById('goto-register').addEventListener('click', () => {
        ui.showSigninMessage('');
        ui.showRegisterView();
    });

    document.getElementById('goto-signin').addEventListener('click', () => {
        ui.showRegisterMessage('');
        ui.showAuthView();
    });

    const startGoogle = async () => {
        const { error } = await db.auth.signInWithOAuth({
            provider: 'google',
            options: { redirectTo: window.location.origin }
        });
        if (error) {
            ui.showSigninMessage(error.message, true);
            ui.showRegisterMessage(error.message, true);
        }
    };
    document.getElementById('google-signin-btn').addEventListener('click', startGoogle);
    document.getElementById('google-register-btn').addEventListener('click', startGoogle);

    ui.logoutBtn.addEventListener('click', async () => {
        await db.auth.signOut();
        ui.showAuthView();
        ui.showSigninMessage('');
    });
}
