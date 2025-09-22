import { authClient } from "@/lib/auth-client"; //import the auth client

export const signUp = async (email: string, password: string, name: string, image: string) => {
	try {
		console.log(email, password, name, image);
		const { data, error } = await authClient.signUp.email({
			email,
			password,
			name,
		});
		console.log(data, error);
		return { data, error };
	} catch (error) {
		console.log(error);
		return { data: null, error: error as any };
	}
};

export const signIn = async (email: string, password: string) => {
	try {
		console.log(email, password);
		const { data, error } = await authClient.signIn.email({
			email,
			password,
		});
		console.log(data, error);
		return { data, error };
	} catch (error) {
		console.log(error);
		return { data: null, error: error as any };
	}
};

export const signOut = async () => {
	try {
		const { data, error } = await authClient.signOut();
		console.log(data, error);
		return { data, error };
	} catch (error) {
		console.log(error);
		return { data: null, error: error as any };
	}
};