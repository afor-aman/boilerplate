'use client';

import React from 'react';
import { Button } from '@/components/ui/button';
import { signOut } from '@/utils/authHelperClient';
import { useRouter } from 'next/navigation';

const DashboardNavbar = () => {
    const router = useRouter();

    const handleLogout = () => {
        signOut();
        router.push('/');
    };

    return (
        <Button variant="outline" onClick={handleLogout} className="text-sm">
            Logout
        </Button>
    );
};

export default DashboardNavbar;
