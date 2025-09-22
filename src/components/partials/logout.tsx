import React from 'react'
import { signOut } from '@/utils/authHelperClient'  
import { Button } from '@/components/ui/button'

const logout = () => {
  return (
    <div>
        <Button onClick={() => signOut()}>Logout</Button>
    </div>
  )
}

export default logout