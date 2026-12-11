const signinSection = document.getElementById('signin-section');
const registerSection = document.getElementById('register-section');
const dashboardSection = document.getElementById('dashboard-section');
const logoutBtn = document.getElementById('logout-btn');
const signinMessage = document.getElementById('signin-message');
const registerMessage = document.getElementById('register-message');
const fileList = document.getElementById('file-list');

export const ui = {
    signinSection,
    registerSection,
    dashboardSection,
    logoutBtn,
    fileList,

    showAuthView: () => {
        signinSection.classList.remove('hidden');
        registerSection.classList.add('hidden');
        dashboardSection.classList.add('hidden');
    },

    showRegisterView: () => {
        registerSection.classList.remove('hidden');
        signinSection.classList.add('hidden');
        dashboardSection.classList.add('hidden');
    },

    showDashboardView: () => {
        signinSection.classList.add('hidden');
        registerSection.classList.add('hidden');
        dashboardSection.classList.remove('hidden');
    },

    showSigninMessage: (text, isError = false) => {
        signinMessage.textContent = text;
        signinMessage.style.color = isError ? '#dc2626' : '#737373';
    },

    showRegisterMessage: (text, isError = false) => {
        registerMessage.textContent = text;
        registerMessage.style.color = isError ? '#dc2626' : '#737373';
    }
};
