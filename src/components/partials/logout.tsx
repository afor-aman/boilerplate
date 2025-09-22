'use client'
import React from 'react'
import { signOut } from '@/utils/authHelperClient'  
import { Button } from '@/components/ui/button'
import { useRouter } from 'next/navigation'

const logout = () => {
    const router = useRouter()
    const handleLogout = () => {
        signOut()
        router.push("/")
    }
  return (
    <div>
        <Button onClick={handleLogout}>Logout</Button>
    </div>
  )
}

export default logout