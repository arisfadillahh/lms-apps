'use client';

import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { Menu, X, Home, Users, GraduationCap, BookOpen, CalendarOff, FileText, MessageCircle, Package, Image as ImageIcon, Wallet, BookMarked, Megaphone, ClipboardCheck, FileUp, LucideIcon } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { canAccessMenu, isSuperAdmin, type AdminPermissions } from '@/lib/permissions';
import { MENU_ITEMS, SIDEBAR_STRUCTURE } from '@/lib/adminMenu';

type NavLink = {
    id?: string;  // Menu ID for permission checking
    href: string;
    label: string;
    icon: LucideIcon;
};



const COACH_LINKS: NavLink[] = [
    { href: '/coach/dashboard', label: 'Dashboard', icon: Home },
    { href: '/coach/rubrics', label: 'Rubrik', icon: ClipboardCheck },
    { href: '/coach/makeup', label: 'Tugas Susulan', icon: FileUp },
    { href: '/coach/leave', label: 'Pengajuan Izin', icon: CalendarOff },
    { href: '/coach/portfolios', label: 'Review Portofolio', icon: ImageIcon },
];

const CODER_LINKS: NavLink[] = [
    { href: '/coder/dashboard', label: 'Dashboard', icon: Home },
    { href: '/coder/materials', label: 'Materi', icon: BookOpen },
    { href: '/coder/makeup', label: 'Tugas Susulan', icon: FileUp },
    { href: '/coder/reports', label: 'Rapor & Portofolio', icon: ImageIcon },
];

type MobileNavProps = {
    role: 'ADMIN' | 'COACH' | 'CODER';
    username?: string;
    adminPermissions?: AdminPermissions;
};

export default function MobileNav({ role, username = '', adminPermissions = null }: MobileNavProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [mounted, setMounted] = useState(false);
    const pathname = usePathname();

    useEffect(() => {
        setMounted(true);
    }, []);

    // Permission check for admins
    const canAccess = (id: string) => {
        if (id === 'dashboard') return true;
        if (isSuperAdmin(username, adminPermissions)) return true;
        return canAccessMenu(username, adminPermissions, id);
    };

    return (
        <>
            {/* Mobile Only Styles */}
            <style>{`
                .mobile-nav-trigger { display: none; }
                @media (max-width: 768px) {
                    .mobile-nav-trigger { display: flex !important; }
                }
            `}</style>

            {/* Hamburger Button */}
            <button
                className="mobile-nav-trigger"
                onClick={() => setIsOpen(true)}
                style={{
                    display: 'none', alignItems: 'center', justifyContent: 'center',
                    width: '40px', height: '40px', borderRadius: '10px',
                    background: '#fff', border: '1px solid #e2e8f0', cursor: 'pointer',
                    boxShadow: '0 2px 4px rgba(0,0,0,0.05)',
                }}
                aria-label="Buka menu navigasi"
            >
                <Menu size={22} color="#1e293b" />
            </button>

            {/* Mobile Sidebar Overlay */}
            {mounted && createPortal(
                <AnimatePresence>
                    {isOpen && (
                        <>
                            <motion.div
                                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                                onClick={() => setIsOpen(false)}
                                style={{ position: 'fixed', inset: 0, background: 'rgba(0, 0, 0, 0.5)', zIndex: 1000 }}
                            />

                            <motion.div
                                initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }}
                                transition={{ type: 'spring', damping: 25, stiffness: 300 }}
                                style={{
                                    position: 'fixed', left: 0, top: 0, bottom: 0,
                                    width: '280px', maxWidth: '85vw', 
                                    background: role === 'COACH' ? '#0a1428' : '#ffffff',
                                    zIndex: 1001, display: 'flex', flexDirection: 'column',
                                    boxShadow: '4px 0 20px rgba(0, 0, 0, 0.1)',
                                }}
                            >
                                <div style={{
                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                    padding: '1rem 1.25rem', borderBottom: `1px solid ${role === 'COACH' ? '#1e293b' : '#f1f5f9'}`,
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                        <Image src="/favicon.ico" alt="Clevio LMS" width={28} height={28} />
                                        <span style={{ fontSize: '1.1rem', fontWeight: 700, color: role === 'COACH' ? '#ffffff' : '#1e293b' }}>Clevio LMS</span>
                                    </div>
                                    <button
                                        onClick={() => setIsOpen(false)}
                                        style={{
                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                            width: '32px', height: '32px', borderRadius: '8px',
                                            background: role === 'COACH' ? '#1e293b' : '#f1f5f9', border: 'none', cursor: 'pointer',
                                        }}
                                    >
                                        <X size={18} color={role === 'COACH' ? '#94a3b8' : '#64748b'} />
                                    </button>
                                </div>

                                <nav style={{ flex: 1, overflowY: 'auto', padding: '0.75rem' }}>
                                    {role === 'ADMIN' ? (
                                        // Admin Menu Rendering (using SIDEBAR_STRUCTURE)
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                            {SIDEBAR_STRUCTURE.map((item, idx) => {
                                                if (item.type === 'single') {
                                                    if (!canAccess(item.id)) return null;
                                                    const menu = MENU_ITEMS[item.id];
                                                    const isActive = pathname.startsWith(menu.href);
                                                    const Icon = menu.icon;
                                                    return (
                                                        <Link key={item.id} href={menu.href} onClick={() => setIsOpen(false)} style={{ ...linkStyle, background: isActive ? '#eff6ff' : 'transparent', color: isActive ? '#1e293b' : '#64748b', fontWeight: isActive ? 600 : 500 }}>
                                                            <div style={{ ...iconBoxStyle, background: isActive ? '#3b82f6' : 'transparent', color: isActive ? '#fff' : '#64748b' }}>
                                                                <Icon size={18} />
                                                            </div>
                                                            <span>{menu.label}</span>
                                                        </Link>
                                                    );
                                                } else {
                                                    const visibleChildren = item.children.filter(childId => canAccess(childId));
                                                    if (visibleChildren.length === 0) return null;
                                                    return (
                                                        <div key={idx} style={{ marginBottom: '0.5rem' }}>
                                                            <div style={{ padding: '0.5rem 0.75rem', fontSize: '0.75rem', fontWeight: 600, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                                                {item.label}
                                                            </div>
                                                            {visibleChildren.map(childId => {
                                                                const menu = MENU_ITEMS[childId];
                                                                const isActive = pathname.startsWith(menu.href);
                                                                const Icon = menu.icon;
                                                                return (
                                                                    <Link key={childId} href={menu.href} onClick={() => setIsOpen(false)} style={{ ...linkStyle, background: isActive ? '#eff6ff' : 'transparent', color: isActive ? '#1e293b' : '#64748b', fontWeight: isActive ? 600 : 500 }}>
                                                                        <div style={{ ...iconBoxStyle, background: isActive ? '#3b82f6' : 'transparent', color: isActive ? '#fff' : '#64748b' }}>
                                                                            <Icon size={18} />
                                                                        </div>
                                                                        <span>{menu.label}</span>
                                                                    </Link>
                                                                );
                                                            })}
                                                        </div>
                                                    );
                                                }
                                            })}
                                        </div>
                                    ) : (
                                        // Coach/Coder Menu Rendering (using flat Link lists)
                                        <>
                                            {(role === 'COACH' ? COACH_LINKS : CODER_LINKS).map((link) => {
                                                const isActive = pathname.startsWith(link.href);
                                                const Icon = link.icon;
                                                
                                                let linkBg = 'transparent';
                                                let linkColor = '#64748b';
                                                let iconBg = 'transparent';
                                                let iconColor = '#64748b';

                                                if (role === 'COACH') {
                                                    linkColor = '#94a3b8'; // default text for coach
                                                    iconColor = '#94a3b8'; // default icon for coach
                                                    if (isActive) {
                                                        linkBg = 'rgba(30, 41, 59, 0.5)'; // slate-800/50
                                                        linkColor = '#6bb3ff';
                                                        iconColor = '#6bb3ff';
                                                    }
                                                } else {
                                                    if (isActive) {
                                                        linkBg = '#eff6ff';
                                                        linkColor = '#1e293b';
                                                        iconBg = '#3b82f6';
                                                        iconColor = '#fff';
                                                    }
                                                }

                                                return (
                                                    <Link key={link.href} href={link.href} onClick={() => setIsOpen(false)} style={{ ...linkStyle, background: linkBg, color: linkColor, fontWeight: isActive ? 600 : 500 }}>
                                                        <div style={{ ...iconBoxStyle, background: iconBg, color: iconColor }}>
                                                            <Icon size={18} />
                                                        </div>
                                                        <span>{link.label}</span>
                                                    </Link>
                                                );
                                            })}
                                        </>
                                    )}
                                </nav>
                            </motion.div>
                        </>
                    )}
                </AnimatePresence>,
                document.body
            )}
        </>
    );
}

const linkStyle = {
    display: 'flex', alignItems: 'center', gap: '0.75rem',
    padding: '0.75rem 1rem', borderRadius: '10px',
    fontSize: '0.95rem', textDecoration: 'none', marginBottom: '0.25rem',
    transition: 'all 0.2s'
};

const iconBoxStyle = {
    width: '32px', height: '32px', borderRadius: '8px',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    transition: 'all 0.2s'
};
